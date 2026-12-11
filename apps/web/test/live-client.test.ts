import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@lerntyp/shared';
import { erzeugeLiveClient } from '../src/api/live';
import { SpeicherImArbeitsspeicher } from '../src/api/queue';
import { EreignisSender, naechsteSeq } from '../src/lerndetektive/sender';

/** Minimaler API-Ersatz: Beitritt, Ereignis-Upload (idempotent über sitzung/alias/seq) und Stand. */
function baueServer() {
  const gespeichert = new Map<string, EventEnvelope>();
  let netzWeg = false;
  const aufrufe: string[] = [];
  const fetchAttrappe = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const pfad = String(url);
    aufrufe.push(`${init?.method ?? 'GET'} ${pfad}`);
    if (netzWeg) throw new TypeError('Failed to fetch');
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (pfad === '/api/beitritt') {
      if (body.alias === 'Unbekannt-99') return json(404, { fehler: 'beitritt_unbekannt', meldung: 'unbekannt' });
      const eigene = [...gespeichert.values()].filter((e) => e.teilnehmer_alias === body.alias);
      return json(200, {
        token: 'T1',
        teilnehmer: { alias: body.alias, rotation: 'ROT1', seed: 7 },
        sitzung: { id: 'S1', art: 'haupt', bezug_sitzung_id: null },
        stand: { stunde: 'haupt', sitzung: 'S1', freigabe: 'start' },
        resume: { naechste_seq: eigene.length, ereignisse: eigene },
      });
    }
    if (pfad === '/api/ereignisse') {
      const neu: string[] = [];
      const vorhanden: string[] = [];
      for (const e of body.ereignisse as EventEnvelope[]) {
        const key = `${e.sitzung}/${e.teilnehmer_alias}/${e.client_seq}`;
        if (gespeichert.has(key)) vorhanden.push(e.id);
        else {
          gespeichert.set(key, e);
          neu.push(e.id);
        }
      }
      return json(200, { gespeichert: neu.length, bereits_vorhanden: vorhanden.length, gespeichert_ids: neu, bereits_vorhanden_ids: vorhanden, bestaetigung: [] });
    }
    return json(404, { fehler: 'nicht_gefunden', meldung: '' });
  };
  return { gespeichert, aufrufe, setzeNetz: (weg: boolean) => (netzWeg = weg), fetchAttrappe };
}

const hilfe = (sender: EreignisSender) => sender.erzeuge('hilfe_angefordert', {});

describe('Live-Adapter (Kind)', () => {
  let server: ReturnType<typeof baueServer>;
  beforeEach(() => {
    server = baueServer();
    vi.stubGlobal('fetch', server.fetchAttrappe);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Beitritt ist zwischengespeichert: ein zweiter Aufruf mit gleichem Code und Alias fragt den Server nicht noch einmal', async () => {
    const client = erzeugeLiveClient({ speicher: new SpeicherImArbeitsspeicher(), takt_ms: 0 });
    await client.joinSession('K7M2QX', 'Fuchs-27');
    await client.joinSession('k7m2qx', 'Fuchs-27');
    expect(server.aufrufe.filter((a) => a.includes('/api/beitritt'))).toHaveLength(1);
  });

  it('Offline weiterarbeiten: Ereignisse bleiben lokal sichtbar und kommen nach dem Netz genau einmal an', async () => {
    const client = erzeugeLiveClient({ speicher: new SpeicherImArbeitsspeicher(), takt_ms: 0 });
    await client.joinSession('K7M2QX', 'Fuchs-27');
    const sender = new EreignisSender({ sitzung: 'S1', alias: 'Fuchs-27', startSeq: 0 });
    server.setzeNetz(true);
    for (let i = 0; i < 3; i++) await client.sendEvents([hilfe(sender)]);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.gespeichert.size).toBe(0);
    expect(await client.getEvents({ alias: 'Fuchs-27' })).toHaveLength(3); // die Oberfläche arbeitet auf lokalen Ereignissen weiter
    expect(client.status().offen).toBe(3);
    expect(client.status().online).toBe(false);

    server.setzeNetz(false);
    await client.sendEvents([hilfe(sender)]); // nächste Aktion schickt den Rest mit
    await vi.waitFor(() => expect(server.gespeichert.size).toBe(4));
    await vi.waitFor(() => expect(client.status().offen).toBe(0));
    expect([...server.gespeichert.values()].map((e) => e.client_seq).sort()).toEqual([0, 1, 2, 3]);
  });

  it('Resume auf einem anderen Tablet: Zählung geht beim Server-Stand weiter, nichts wird doppelt gespeichert', async () => {
    const a = erzeugeLiveClient({ speicher: new SpeicherImArbeitsspeicher(), takt_ms: 0 });
    await a.joinSession('K7M2QX', 'Fuchs-27');
    const senderA = new EreignisSender({ sitzung: 'S1', alias: 'Fuchs-27', startSeq: 0 });
    await a.sendEvents([hilfe(senderA), hilfe(senderA)]);
    await vi.waitFor(() => expect(server.gespeichert.size).toBe(2));

    const b = erzeugeLiveClient({ speicher: new SpeicherImArbeitsspeicher(), takt_ms: 0 });
    await b.joinSession('K7M2QX', 'Fuchs-27');
    const lokal = await b.getEvents({ alias: 'Fuchs-27' });
    expect(lokal).toHaveLength(2);
    expect(naechsteSeq(lokal, 'S1', 'Fuchs-27')).toBe(2);
    const senderB = new EreignisSender({ sitzung: 'S1', alias: 'Fuchs-27', startSeq: naechsteSeq(lokal, 'S1', 'Fuchs-27') });
    await b.sendEvents([hilfe(senderB)]);
    await vi.waitFor(() => expect(server.gespeichert.size).toBe(3));
  });

  it('unbekannter Alias: Beitritt scheitert mit API-Fehler', async () => {
    const client = erzeugeLiveClient({ speicher: new SpeicherImArbeitsspeicher(), takt_ms: 0 });
    await expect(client.joinSession('K7M2QX', 'Unbekannt-99')).rejects.toMatchObject({ status: 404 });
  });

  it('nicht gesendete Ereignisse aus dem Speicher werden beim nächsten Start mit dem Resume zusammengeführt', async () => {
    const speicher = new SpeicherImArbeitsspeicher();
    const a = erzeugeLiveClient({ speicher, takt_ms: 0 });
    await a.joinSession('K7M2QX', 'Fuchs-27');
    server.setzeNetz(true);
    const sender = new EreignisSender({ sitzung: 'S1', alias: 'Fuchs-27', startSeq: 0 });
    await a.sendEvents([hilfe(sender), hilfe(sender)]);
    await new Promise((r) => setTimeout(r, 20));
    expect(server.gespeichert.size).toBe(0);

    // „Neustart“: neuer Adapter, gleicher dauerhafter Speicher, Netz wieder da
    server.setzeNetz(false);
    const b = erzeugeLiveClient({ speicher, takt_ms: 0 });
    await b.joinSession('K7M2QX', 'Fuchs-27');
    const lokal = await b.getEvents({ alias: 'Fuchs-27' });
    expect(naechsteSeq(lokal, 'S1', 'Fuchs-27')).toBe(2);
    await vi.waitFor(() => expect(server.gespeichert.size).toBe(2));
  });
});
