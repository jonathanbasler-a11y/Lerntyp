/**
 * Lasttest für eine Klassengröße (P5): simuliert 30 Tablets mit Beitritt und einem Ereignis-Schwall gegen eine LAUFENDE API.
 * Nicht Teil der CI. Nur Node-`fetch`, keine Abhängigkeiten.
 *
 *   # Terminal 1: API mit temporärer Datenbank und hohen Rate-Limits (Test von einer IP aus)
 *   LERNTYP_DB_PATH=/tmp/lasttest.sqlite LERNTYP_PLANER=0 LERNTYP_RATE_GLOBAL=100000 LERNTYP_RATE_EREIGNISSE=100000 LERNTYP_RATE_BEITRITT=100000 npm run start -w @lerntyp/api
 *   # Terminal 2: Klasse anlegen (gleiche DB), dann
 *   npm run lasttest -- --url http://127.0.0.1:3000 --zugangscode XXXX-XXXX-XXXX-XXXX --kinder 30 --ereignisse 150 --batch 25
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:3000' },
    zugangscode: { type: 'string' },
    kinder: { type: 'string', default: '30' },
    ereignisse: { type: 'string', default: '150' },
    batch: { type: 'string', default: '25' },
    // Pause zwischen zwei Batches eines Tablets (die echte App sendet im Takt, nicht am Stück).
    'pause-ms': { type: 'string', default: '200' },
  },
});
if (!values.zugangscode) {
  console.error('--zugangscode ist Pflicht (Klasse vorher mit klasse:anlegen erzeugen).');
  process.exit(2);
}
const basis = values.url!.replace(/\/$/, '');
const anzahlKinder = Number(values.kinder);
const proKind = Number(values.ereignisse);
const batchGroesse = Number(values.batch);
const pauseMs = Number(values['pause-ms']);

const dauern = new Map<string, number[]>();
const fehler = new Map<string, number>();
const messe = async (name: string, fn: () => Promise<Response>, ok: (r: Response) => boolean = (r) => r.ok): Promise<Response | null> => {
  const t0 = performance.now();
  try {
    const r = await fn();
    const ms = performance.now() - t0;
    (dauern.get(name) ?? dauern.set(name, []).get(name)!).push(ms);
    if (!ok(r)) fehler.set(name, (fehler.get(name) ?? 0) + 1);
    return r;
  } catch {
    fehler.set(name, (fehler.get(name) ?? 0) + 1);
    return null;
  }
};
const json = (token: string | null, body?: unknown): RequestInit => ({
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const schlafen = (ms: number) => new Promise((r) => setTimeout(r, ms));
const perzentil = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]! : NaN;
};

const stationen = ['s1', 's2', 's3'] as const;
/** Gültige Parcours-/Gemeinsam-Ereignisse im Wechsel (die API validiert streng). */
function ereignis(sitzung: string, alias: string, seq: number): Record<string, unknown> {
  const station = stationen[seq % 3]!;
  const basisEv = { id: randomUUID(), sitzung, teilnehmer_alias: alias, zeitstempel: new Date().toISOString(), client_seq: seq };
  switch (seq % 4) {
    case 0:
      return { ...basisEv, modul: 'parcours', typ: 'aufgabe_gezeigt', payload: { station, aufgabe_id: `A${seq}` } };
    case 1:
      return { ...basisEv, modul: 'parcours', typ: 'antwort_abgegeben', payload: { station, aufgabe_id: `A${seq - 1}`, korrekt: seq % 8 !== 1, versuch: 1, rt_ms: 800 + (seq % 500) } };
    case 2:
      return { ...basisEv, modul: 'parcours', typ: 'ziel_gesetzt', payload: { station, ziel: (seq % 5) + 1 } };
    default:
      return { ...basisEv, modul: 'start', typ: 'pause', payload: { aktiv: seq % 8 === 3 } };
  }
}

async function main(): Promise<void> {
  const login = await fetch(`${basis}/api/lehrkraft/anmeldung`, json(null, { zugangscode: values.zugangscode }));
  if (!login.ok) throw new Error(`Anmeldung fehlgeschlagen (${login.status}).`);
  const lehrkraft = ((await login.json()) as { token: string }).token;
  const tn = (await (await fetch(`${basis}/api/cockpit/teilnehmer`, json(lehrkraft))).json()) as { teilnehmer: { alias: string }[] };
  if (tn.teilnehmer.length < anzahlKinder) throw new Error(`Die Klasse hat nur ${tn.teilnehmer.length} Aliasse (gebraucht: ${anzahlKinder}).`);
  const sitz = (await (await fetch(`${basis}/api/sitzung`, json(lehrkraft, { art: 'haupt' }))).json()) as { sitzung: { id: string; code: string } };
  const aliasse = tn.teilnehmer.slice(0, anzahlKinder).map((t) => t.alias);

  console.log(`Lasttest: ${anzahlKinder} Tablets, je ${proKind} Ereignisse in Batches zu ${batchGroesse}, gegen ${basis}`);
  const start = performance.now();
  let laeuft = true;
  // Lehrkraft-Cockpit pollt während der Last (Live-Ansicht).
  const cockpit = (async () => {
    while (laeuft) {
      await messe('cockpit/live', () => fetch(`${basis}/api/cockpit/live?sitzung=${sitz.sitzung.id}`, json(lehrkraft)));
      await schlafen(1000);
    }
  })();

  let gespeichert = 0;
  const tablets = aliasse.map(async (alias) => {
    const r = await messe('beitritt', () => fetch(`${basis}/api/beitritt`, json(null, { sitzungscode: sitz.sitzung.code, alias })));
    if (!r?.ok) return;
    const token = ((await r.json()) as { token: string }).token;
    let seq = 0;
    while (seq < proKind) {
      const batch = Array.from({ length: Math.min(batchGroesse, proKind - seq) }, (_, i) => ereignis(sitz.sitzung.id, alias, seq + i));
      const antwort = await messe('ereignisse', () => fetch(`${basis}/api/ereignisse`, json(token, { ereignisse: batch })));
      if (antwort?.ok) gespeichert += ((await antwort.json()) as { gespeichert: number }).gespeichert;
      seq += batch.length;
      await schlafen(pauseMs);
    }
    await messe('stand', () => fetch(`${basis}/api/stand`, json(token)));
  });
  await Promise.all(tablets);
  laeuft = false;
  await cockpit;
  const dauerS = (performance.now() - start) / 1000;

  console.log(`\nDauer ${dauerS.toFixed(1)} s, ${gespeichert} von ${anzahlKinder * proKind} Ereignissen gespeichert.\n`);
  console.log('Endpunkt         Anzahl   p50 ms   p95 ms   max ms   Fehler');
  let fehlerGesamt = 0;
  for (const [name, xs] of dauern) {
    const f = fehler.get(name) ?? 0;
    fehlerGesamt += f;
    console.log(`${name.padEnd(15)} ${String(xs.length).padStart(7)} ${perzentil(xs, 50).toFixed(1).padStart(8)} ${perzentil(xs, 95).toFixed(1).padStart(8)} ${Math.max(...xs).toFixed(1).padStart(8)} ${String(f).padStart(8)}`);
  }
  for (const [name, f] of fehler) if (!dauern.has(name)) fehlerGesamt += f;
  process.exit(fehlerGesamt > 0 || gespeichert !== anzahlKinder * proKind ? 1 : 0);
}

main().catch((e: unknown) => {
  console.error(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
