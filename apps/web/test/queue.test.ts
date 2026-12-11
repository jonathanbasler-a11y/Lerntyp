import type { EventEnvelope } from '@lerntyp/shared';
import { describe, expect, it } from 'vitest';
import { EreignisQueue, fuehreZusammen, SpeicherImArbeitsspeicher, UploadFehler, type UploadErgebnis } from '../src/api/queue';
import { naechsteSeq } from '../src/lerndetektive/sender';

const ev = (seq: number, alias = 'Fuchs-27', sitzung = 'S1'): EventEnvelope => ({
  id: `${sitzung}-${alias}-${seq}`,
  sitzung,
  teilnehmer_alias: alias,
  modul: 'lerndetektive',
  typ: 'hilfe_angefordert',
  zeitstempel: new Date(Date.UTC(2027, 0, 1, 9, 0, seq)).toISOString(),
  client_seq: seq,
  payload: {},
});

/** Server-Attrappe wie die API: Eindeutigkeit über (sitzung, alias, client_seq), alles-oder-nichts je Stapel. */
class Server {
  readonly gespeichert = new Map<string, EventEnvelope>();
  aufrufe: EventEnvelope[][] = [];
  /** Nächste Aufrufe: speichern, aber die Antwort „geht verloren“ (Netz weg nach dem Speichern). */
  antwortVerloren = 0;
  /** Fehler, die die nächsten Aufrufe werfen. */
  fehler: UploadFehler[] = [];
  /** IDs, die der Server immer als ungültig ablehnt. */
  ungueltig = new Set<string>();

  async hochladen(stapel: EventEnvelope[]): Promise<UploadErgebnis> {
    this.aufrufe.push(stapel);
    const f = this.fehler.shift();
    if (f) throw f;
    if (stapel.some((e) => this.ungueltig.has(e.id))) throw new UploadFehler('ungueltig', 400);
    const neu: string[] = [];
    const vorhanden: string[] = [];
    for (const e of stapel) {
      const key = `${e.sitzung}/${e.teilnehmer_alias}/${e.client_seq}`;
      if (this.gespeichert.has(key)) vorhanden.push(e.id);
      else {
        this.gespeichert.set(key, e);
        neu.push(e.id);
      }
    }
    if (this.antwortVerloren > 0) {
      this.antwortVerloren--;
      throw new UploadFehler('netz');
    }
    return { gespeichert_ids: neu, bereits_vorhanden_ids: vorhanden };
  }
}

function baue(server: Server, extra: Partial<ConstructorParameters<typeof EreignisQueue>[0]> = {}) {
  const verzoegerungen: number[] = [];
  const speicher = new SpeicherImArbeitsspeicher();
  const queue = new EreignisQueue({
    speicher,
    hochladen: (s) => server.hochladen(s),
    setTimer: (_fn, ms) => {
      verzoegerungen.push(ms);
      return verzoegerungen.length;
    },
    loescheTimer: () => undefined,
    ...extra,
  });
  return { queue, speicher, verzoegerungen };
}

describe('EreignisQueue', () => {
  it('sendet Ereignisse und leert die Warteschlange', async () => {
    const server = new Server();
    const { queue } = baue(server);
    for (let i = 0; i < 3; i++) await queue.hinzufuegen(ev(i));
    expect(await queue.flush()).toBe('ok');
    expect(server.gespeichert.size).toBe(3);
    expect(queue.anzahlOffen()).toBe(0);
  });

  it('idempotenter Retry: Antwort geht verloren, zweiter Versuch gilt als Erfolg und speichert nichts doppelt', async () => {
    const server = new Server();
    server.antwortVerloren = 1;
    const { queue, verzoegerungen } = baue(server);
    for (let i = 0; i < 4; i++) await queue.hinzufuegen(ev(i));
    expect(await queue.flush()).toBe('wiederholen');
    expect(queue.anzahlOffen()).toBe(4); // nichts gelöscht, solange keine Bestätigung da ist
    expect(verzoegerungen).toEqual([1000]);
    expect(await queue.flush()).toBe('ok'); // „bereits vorhanden“ = Erfolg
    expect(queue.anzahlOffen()).toBe(0);
    expect(server.gespeichert.size).toBe(4);
    expect(server.aufrufe).toHaveLength(2);
  });

  it('Backoff wächst exponentiell, ist gedeckelt und beginnt nach Erfolg von vorn', async () => {
    const server = new Server();
    server.fehler = Array.from({ length: 8 }, () => new UploadFehler('netz'));
    const { queue, verzoegerungen } = baue(server, { backoffMaxMs: 10_000 });
    await queue.hinzufuegen(ev(0));
    for (let i = 0; i < 8; i++) await queue.flush();
    // Der Timer ist nach dem Ablauf nicht gesetzt (Attrappe feuert nicht): pro Fehlversuch genau einmal geplant, wenn keiner aussteht.
    expect(queue.verzoegerung(1)).toBe(1000);
    expect(queue.verzoegerung(2)).toBe(2000);
    expect(queue.verzoegerung(3)).toBe(4000);
    expect(queue.verzoegerung(4)).toBe(8000);
    expect(queue.verzoegerung(5)).toBe(10_000);
    expect(queue.verzoegerung(20)).toBe(10_000);
    expect(verzoegerungen[0]).toBe(1000);
    expect(await queue.flush()).toBe('ok');
    expect(queue.verzoegerung(1)).toBe(1000);
  });

  it('wiederholt selbstständig über den Timer', async () => {
    const server = new Server();
    server.fehler = [new UploadFehler('netz')];
    let feuer: (() => void) | null = null;
    const { queue } = baue(server, { setTimer: (fn) => ((feuer = fn), 1) });
    await queue.hinzufuegen(ev(0));
    expect(await queue.flush()).toBe('wiederholen');
    expect(feuer).not.toBeNull();
    (feuer as unknown as () => void)();
    await queue.flush(); // wartet auf den laufenden Versuch bzw. startet einen neuen
    expect(queue.anzahlOffen()).toBe(0);
    expect(server.gespeichert.size).toBe(1);
  });

  it('sendet in Stapeln, aufsteigend nach client_seq', async () => {
    const server = new Server();
    const { queue } = baue(server, { maxStapel: 100 });
    const alle = Array.from({ length: 250 }, (_, i) => ev(i));
    for (const e of [...alle].reverse()) await queue.hinzufuegen(e);
    await queue.flush();
    expect(server.aufrufe.map((a) => a.length)).toEqual([100, 100, 50]);
    expect(server.aufrufe[0]?.[0]?.client_seq).toBe(0);
    expect(server.aufrufe[2]?.at(-1)?.client_seq).toBe(249);
    expect(server.gespeichert.size).toBe(250);
  });

  it('überlebt einen Neustart: offene Ereignisse kommen aus dem Speicher', async () => {
    const server = new Server();
    const a = baue(server);
    for (let i = 0; i < 3; i++) await a.queue.hinzufuegen(ev(i));
    const b = new EreignisQueue({ speicher: a.speicher, hochladen: (s) => server.hochladen(s), setTimer: () => 1, loescheTimer: () => undefined });
    await b.init();
    expect(b.anzahlOffen()).toBe(3);
    await b.flush();
    expect(server.gespeichert.size).toBe(3);
    const c = new EreignisQueue({ speicher: a.speicher, hochladen: (s) => server.hochladen(s) });
    await c.init();
    expect(c.anzahlOffen()).toBe(0); // bestätigte Ereignisse sind auch im Speicher gelöscht
  });

  it('nimmt dieselbe Ereignis-ID nur einmal auf', async () => {
    const server = new Server();
    const { queue } = baue(server);
    await queue.hinzufuegen(ev(0));
    await queue.hinzufuegen(ev(0));
    expect(queue.anzahlOffen()).toBe(1);
  });

  it('Ereignisse, die während des Sendens dazukommen, werden noch mitgenommen', async () => {
    const server = new Server();
    const { queue } = baue(server, {
      hochladen: async (s) => {
        const r = await server.hochladen(s);
        if (server.aufrufe.length === 1) await queue.hinzufuegen(ev(99));
        return r;
      },
    });
    await queue.hinzufuegen(ev(0));
    await queue.flush();
    expect(server.gespeichert.size).toBe(2);
    expect(queue.anzahlOffen()).toBe(0);
  });

  it('sortiert ein ungültiges Ereignis aus, ohne die anderen zu blockieren', async () => {
    const server = new Server();
    server.ungueltig.add(ev(1).id);
    const { queue } = baue(server);
    for (let i = 0; i < 4; i++) await queue.hinzufuegen(ev(i));
    expect(await queue.flush()).toBe('ok');
    expect(server.gespeichert.size).toBe(3);
    expect(queue.anzahlOffen()).toBe(0);
    expect(queue.abgelehnte().map((e) => e.client_seq)).toEqual([1]);
  });

  it('meldet sich bei abgelaufenem Token neu an und sendet weiter', async () => {
    const server = new Server();
    server.fehler = [new UploadFehler('auth', 401)];
    let angemeldet = 0;
    const { queue } = baue(server, { erneuereAuth: async () => ++angemeldet > 0 });
    await queue.hinzufuegen(ev(0));
    expect(await queue.flush()).toBe('ok');
    expect(angemeldet).toBe(1);
    expect(server.gespeichert.size).toBe(1);
  });

  it('ohne neues Token bleibt alles in der Warteschlange', async () => {
    const server = new Server();
    server.fehler = [new UploadFehler('auth', 401)];
    const { queue } = baue(server, { erneuereAuth: async () => false });
    await queue.hinzufuegen(ev(0));
    expect(await queue.flush()).toBe('wiederholen');
    expect(queue.anzahlOffen()).toBe(1);
  });
});

describe('Resume und client_seq', () => {
  it('führt Server-Stand und lokal Offenes ohne Doppelte zusammen', () => {
    const server = [ev(0), ev(1), ev(2)];
    const offen = [ev(2), ev(3), ev(4)];
    expect(fuehreZusammen(server, offen).map((e) => e.client_seq)).toEqual([0, 1, 2, 3, 4]);
  });

  it('setzt die Zählung nach dem Resume dort fort, wo Server und lokale Warteschlange aufhören', () => {
    const server = [ev(0), ev(1), ev(2)];
    expect(naechsteSeq(fuehreZusammen(server, []), 'S1', 'Fuchs-27')).toBe(3);
    expect(naechsteSeq(fuehreZusammen(server, [ev(3), ev(4)]), 'S1', 'Fuchs-27')).toBe(5);
    // andere Sitzung / anderer Alias zählen getrennt
    expect(naechsteSeq(fuehreZusammen(server, []), 'S2', 'Fuchs-27')).toBe(0);
    expect(naechsteSeq(fuehreZusammen(server, []), 'S1', 'Igel-14')).toBe(0);
  });
});
