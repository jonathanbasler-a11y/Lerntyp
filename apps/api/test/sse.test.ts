import { afterEach, describe, expect, it } from 'vitest';
import { ereignis, neuesSystem, type System } from './helpers';

let sys: System | undefined;
afterEach(async () => {
  await sys?.app.close();
  sys = undefined;
});

interface SseEreignis {
  event: string;
  data: Record<string, unknown>;
}

/** Liest einen SSE-Strom, bis `bis` erfüllt ist (oder die Zeit abläuft). */
async function lese(url: string, token: string, bisAbfrage: (e: SseEreignis[]) => boolean, ausloeser: () => Promise<void>, viaQuery = false): Promise<{ status: number; ereignisse: SseEreignis[] }> {
  const abbruch = new AbortController();
  const res = await fetch(viaQuery ? `${url}${url.includes('?') ? '&' : '?'}token=${token}` : url, { headers: viaQuery ? {} : { authorization: `Bearer ${token}` }, signal: abbruch.signal });
  const ereignisse: SseEreignis[] = [];
  if (res.status !== 200) return { status: res.status, ereignisse };
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let puffer = '';
  let ausgeloest = false;
  const frist = Date.now() + 5000;
  while (Date.now() < frist) {
    const { value, done } = await reader.read();
    if (done) break;
    puffer += dec.decode(value, { stream: true });
    let i: number;
    while ((i = puffer.indexOf('\n\n')) >= 0) {
      const block = puffer.slice(0, i);
      puffer = puffer.slice(i + 2);
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (event && data) ereignisse.push({ event, data: JSON.parse(data) as Record<string, unknown> });
    }
    if (!ausgeloest && ereignisse.length > 0) {
      ausgeloest = true;
      await ausloeser();
    }
    if (bisAbfrage(ereignisse)) break;
  }
  abbruch.abort();
  return { status: res.status, ereignisse };
}

async function starte(s: System): Promise<string> {
  await s.app.listen({ port: 0, host: '127.0.0.1' });
  const addr = s.app.server.address();
  return `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
}

describe('SSE /api/events', () => {
  it('liefert eine Freigabe-Änderung an Lehrkraft und Kind, Live-Status nur an die Lehrkraft', async () => {
    sys = await neuesSystem({ aliasse: 3 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    const alias = sys.aliasse[0]!;
    const kind = await sys.beitritt(sitzung.code, alias);
    const basis = await starte(sys);
    const s = sys;

    const freigeben = async () => {
      const r = await fetch(`${basis}/api/freigabe`, { method: 'POST', headers: { authorization: `Bearer ${lk}`, 'content-type': 'application/json' }, body: JSON.stringify({ sitzung: sitzung.id, freigabe: 'lernen' }) });
      expect(r.status).toBe(200);
      const up = await fetch(`${basis}/api/ereignisse`, { method: 'POST', headers: { authorization: `Bearer ${kind.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ereignisse: [ereignis(sitzung.id, alias, 0, 'start', 'hilfe_angefordert')] }) });
      expect(up.status).toBe(200);
    };

    const [fuerLehrkraft, fuerKind] = await Promise.all([
      lese(`${basis}/api/events?sitzung=${sitzung.id}`, lk, (e) => e.some((x) => x.event === 'live' && x.data['hilfe'] === true), freigeben),
      lese(`${basis}/api/events`, kind.token, (e) => e.some((x) => x.event === 'stand' && x.data['freigabe'] === 'lernen'), async () => {
        // Das Kind-Abo startet parallel; die Freigabe löst die Lehrkraft-Verbindung aus. Kurz warten, bis das Kind verbunden ist.
        await new Promise((r) => setTimeout(r, 300));
        await s.freigabe(lk, sitzung.id, 'lernen');
      }, true),
    ]);

    expect(fuerLehrkraft.status).toBe(200);
    expect(fuerLehrkraft.ereignisse[0]).toMatchObject({ event: 'stand', data: { sitzung: sitzung.id, freigabe: 'ueberzeugung_vorher' } });
    expect(fuerLehrkraft.ereignisse.some((e) => e.event === 'stand' && e.data['freigabe'] === 'lernen')).toBe(true);
    const live = fuerLehrkraft.ereignisse.find((e) => e.event === 'live' && e.data['hilfe'] === true);
    expect(live?.data['alias']).toBe(alias);
    expect(fuerKind.status).toBe(200);
    expect(fuerKind.ereignisse.some((e) => e.event === 'stand' && e.data['freigabe'] === 'lernen')).toBe(true);
    expect(fuerKind.ereignisse.some((e) => e.event === 'live')).toBe(false);
  });

  it('verlangt ein Token und schützt fremde Sitzungen', async () => {
    sys = await neuesSystem({ aliasse: 2 });
    const lk = await sys.lehrkraftToken();
    const sitzung = await sys.neueSitzung('haupt', lk);
    const kind = await sys.beitritt(sitzung.code, sys.aliasse[0]!);
    const basis = await starte(sys);
    expect((await fetch(`${basis}/api/events`)).status).toBe(401);
    expect((await fetch(`${basis}/api/events?token=kaputt`)).status).toBe(401);
    expect((await fetch(`${basis}/api/events?sitzung=andere`, { headers: { authorization: `Bearer ${kind.token}` } })).status).toBe(403);
    const ok = await fetch(`${basis}/api/events`, { headers: { authorization: `Bearer ${kind.token}` } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toContain('text/event-stream');
    expect(ok.headers.get('content-security-policy')).toContain("default-src 'none'");
    await ok.body!.cancel();
  });
});
