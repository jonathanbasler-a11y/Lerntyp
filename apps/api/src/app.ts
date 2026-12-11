import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Writable } from 'node:stream';
import { z, ZodError } from 'zod';
import { neuerSeed, parseEvent, payloadSchemaFor, rotationFuerBeitritt, type EventEnvelope } from '@lerntyp/shared';
import { erzeugeToken, hashZugangscode, normalisiereCode, pruefeToken, pruefeZugangscode, zerlegeZugangscode, zufallsZeichen, type TokenInhalt } from './auth';
import { Bus } from './bus';
import { ladeConfig, type Config } from './config';
import { ladeInhalte, type Inhalte } from './daten';
import { oeffneDb } from './db';
import { antwortAusEreignis, einzelprofil, klassenAuswertung, liveZeile, liveZeilen, phasenFuer, sitzungsIds, standVon } from './fachlich';
import type { Repo } from './repo';
import { SqliteRepo } from './repo-sqlite';
import { SICHERHEITS_HEADER } from './security';
import { VERSION } from './version';
import type { EreignisRow, SitzungRow } from './types';

export interface AppOptionen {
  config?: Partial<Config>;
  repo?: Repo;
  inhalte?: Inhalte;
  /** Ziel der Logzeilen (Standard: stdout); für Tests. */
  logStream?: Writable;
}

export class HttpFehler extends Error {
  constructor(
    readonly status: number,
    readonly fehler: string,
    meldung: string,
    readonly details?: unknown,
  ) {
    super(meldung);
  }
}

const MAX_BATCH = 200;
const MAX_PAYLOAD_BYTES = 4096;

const Alias = z.string().min(1).max(40);
const SitzungId = z.string().min(1).max(64);

const issues = (e: ZodError) => e.issues.map((i) => ({ pfad: i.path.join('.'), meldung: i.message }));

function lies<T extends z.ZodType>(schema: T, daten: unknown): z.infer<T> {
  const r = schema.safeParse(daten);
  if (!r.success) throw new HttpFehler(400, 'ungueltige_anfrage', 'Die Anfrage ist ungültig.', issues(r.error));
  return r.data;
}

const ohneEmpfang = (e: EreignisRow): EventEnvelope => {
  const kopie: Partial<EreignisRow> = { ...e };
  delete kopie.empfangen_am;
  return kopie as EventEnvelope;
};

/** Höchste lückenlose `client_seq` (−1, wenn 0 fehlt) und fehlende Nummern unterhalb der höchsten gespeicherten. */
export function bestaetigung(seqs: readonly number[]): { bestaetigt_bis: number; luecken: number[] } {
  const menge = new Set(seqs);
  let bis = -1;
  while (menge.has(bis + 1)) bis++;
  const max = seqs.length ? Math.max(...seqs) : -1;
  const luecken: number[] = [];
  for (let i = bis + 1; i < max && luecken.length < 100; i++) if (!menge.has(i)) luecken.push(i);
  return { bestaetigt_bis: bis, luecken };
}

export async function buildApp(opt: AppOptionen = {}): Promise<FastifyInstance> {
  const basis = ladeConfig();
  const config: Config = { ...basis, ...opt.config, rateLimit: { ...basis.rateLimit, ...opt.config?.rateLimit } };
  const eigenesRepo = !opt.repo;
  const repo: Repo = opt.repo ?? new SqliteRepo(oeffneDb(config.dbPath));
  const inhalte = opt.inhalte ?? ladeInhalte(config.dataDir);
  const bus = new Bus();
  const offeneStroeme = new Set<ServerResponse>();
  const jetzt = () => new Date().toISOString();

  // Logs ohne IP-Adressen (03 §8): nur Methode, Routenmuster (ohne Query und ohne Alias im Pfad), Status und Dauer.
  // Fastifys Standard-Serializer würde remoteAddress und Host ausgeben; Header (x-forwarded-for, authorization) werden nie geloggt.
  const logger =
    config.logLevel === 'silent'
      ? false
      : {
          level: config.logLevel,
          base: null,
          ...(opt.logStream ? { stream: opt.logStream } : {}),
          serializers: {
            req: (req: FastifyRequest) => ({ method: req.method, route: req.routeOptions?.url ?? '(keine Route)' }),
            res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
          },
        };
  const app = Fastify({ logger, trustProxy: config.trustProxy, bodyLimit: 512 * 1024 });

  // Sicherheits-Header an jeder Antwort (auch bei Fehlern, 404 und SSE).
  app.addHook('onRequest', async (_req, reply) => {
    for (const [k, v] of Object.entries(SICHERHEITS_HEADER)) reply.header(k, v);
    reply.header('cache-control', 'no-store');
  });
  if (config.corsOrigin) {
    await app.register(cors, { origin: config.corsOrigin, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['authorization', 'content-type'] });
  }
  await app.register(rateLimit, {
    global: true,
    max: config.rateLimit.global,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, error: 'Too Many Requests', message: `Zu viele Anfragen. Bitte in ${Math.ceil(ctx.ttl / 1000)} Sekunden erneut versuchen.` }),
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err instanceof HttpFehler) return reply.code(err.status).send({ fehler: err.fehler, meldung: err.message, ...(err.details ? { details: err.details } : {}) });
    if (err instanceof ZodError) return reply.code(400).send({ fehler: 'ungueltige_anfrage', meldung: 'Die Anfrage ist ungültig.', details: issues(err) });
    const status = err.statusCode ?? 500;
    if (status === 429) return reply.code(429).send({ fehler: 'zu_viele_anfragen', meldung: err.message });
    if (status < 500) return reply.code(status).send({ fehler: 'ungueltige_anfrage', meldung: err.message });
    req.log.error({ fehler: err.message }, 'Serverfehler');
    return reply.code(500).send({ fehler: 'serverfehler', meldung: 'Interner Fehler.' });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ fehler: 'nicht_gefunden', meldung: 'Unbekannter Pfad.' }));

  // ---- Auth ---------------------------------------------------------------

  const bearer = (req: FastifyRequest, auchQuery = false): TokenInhalt | null => {
    const h = req.headers.authorization;
    let roh = h?.startsWith('Bearer ') ? h.slice(7).trim() : undefined;
    if (!roh && auchQuery) roh = (req.query as { token?: string } | undefined)?.token;
    return roh ? pruefeToken(config.tokenSecret, roh) : null;
  };
  const lehrkraft = (req: FastifyRequest) => {
    const t = bearer(req);
    if (!t) throw new HttpFehler(401, 'nicht_angemeldet', 'Anmeldung mit dem Zugangscode der Klasse erforderlich.');
    if (t.r !== 'lehrkraft') throw new HttpFehler(403, 'verboten', 'Nur für Lehrkräfte.');
    return t;
  };
  const kind = (req: FastifyRequest) => {
    const t = bearer(req);
    if (!t) throw new HttpFehler(401, 'nicht_angemeldet', 'Beitritt mit Sitzungscode und Alias erforderlich.');
    if (t.r !== 'kind') throw new HttpFehler(403, 'verboten', 'Nur für Kinder-Tablets.');
    return t;
  };

  const sitzungDerKlasse = async (klasseId: string, id: string | undefined): Promise<SitzungRow> => {
    let s: SitzungRow | null;
    if (id) s = await repo.sitzung(id);
    else s = (await repo.sitzungenDerKlasse(klasseId)).at(-1) ?? null;
    if (!s || s.klasse_id !== klasseId) throw new HttpFehler(404, 'sitzung_unbekannt', 'Sitzung nicht gefunden.');
    return s;
  };
  const mitHinweis = <T extends object>(daten: T) => ({ hinweis: inhalte.hinweis, ...daten });
  const SitzungQuery = z.object({ sitzung: SitzungId.optional() });

  const veroeffentlicheLive = async (sitzung: SitzungRow, alias: string) => {
    const t = await repo.teilnehmer(sitzung.klasse_id, alias);
    if (!t) return;
    bus.veroeffentliche({ art: 'live', klasseId: sitzung.klasse_id, sitzungId: sitzung.id, daten: await liveZeile(repo, inhalte, sitzung, t, jetzt()) });
  };

  // ---- Allgemein ----------------------------------------------------------

  // Health-Check mit Datenbankprüfung (`select 1`); ohne Kinderdaten, ohne Pfade.
  app.get('/api/health', async (_req, reply) => {
    try {
      await repo.ping();
      return { status: 'ok', db: 'ok', version: VERSION };
    } catch {
      return reply.code(503).send({ status: 'fehler', db: 'fehler', version: VERSION });
    }
  });

  // ---- Lehrkraft ----------------------------------------------------------

  app.post('/api/lehrkraft/anmeldung', { config: { rateLimit: { max: config.rateLimit.anmeldung, timeWindow: '1 minute' } } }, async (req) => {
    const { zugangscode } = lies(z.object({ zugangscode: z.string().min(1).max(64) }), req.body);
    const teile = zerlegeZugangscode(zugangscode);
    const klasse = teile ? await repo.klasse(teile.klasseId) : null;
    // Bei unbekannter Klasse trotzdem rechnen, damit die Antwortzeit nichts verrät.
    const ok = pruefeZugangscode(teile?.code ?? 'x', klasse?.zugangscode_hash ?? hashZugangscode('x'));
    if (!klasse || !ok) throw new HttpFehler(401, 'zugangscode_ungueltig', 'Der Zugangscode stimmt nicht.');
    const exp = Math.floor(Date.now() / 1000) + config.lehrkraftTokenSekunden;
    return { token: erzeugeToken(config.tokenSecret, { r: 'lehrkraft', k: klasse.id, exp }), laeuft_ab_am: new Date(exp * 1000).toISOString(), klasse: { id: klasse.id, name_intern: klasse.name_intern } };
  });

  app.post('/api/sitzung', async (req, reply) => {
    const t = lehrkraft(req);
    const b = lies(z.object({ art: z.enum(['haupt', 'folge']), bezug_sitzung_id: SitzungId.optional() }), req.body);
    let bezug: string | null = null;
    if (b.art === 'folge') {
      const haupt = b.bezug_sitzung_id ? await repo.sitzung(b.bezug_sitzung_id) : ((await repo.sitzungenDerKlasse(t.k)).filter((s) => s.art === 'haupt').at(-1) ?? null);
      if (!haupt || haupt.klasse_id !== t.k || haupt.art !== 'haupt') throw new HttpFehler(400, 'bezug_ungueltig', 'Eine Folgestunde braucht eine Hauptstunde derselben Klasse.');
      bezug = haupt.id;
    } else if (b.bezug_sitzung_id) {
      throw new HttpFehler(400, 'bezug_ungueltig', 'Nur eine Folgestunde hat einen Bezug.');
    }
    for (let versuch = 0; ; versuch++) {
      try {
        const s = await repo.sitzungAnlegen({ id: randomUUID(), code: zufallsZeichen(6), jetzt: jetzt(), klasseId: t.k, art: b.art, bezugSitzungId: bezug, freigabe: phasenFuer(b.art)[0]! });
        return reply.code(201).send({ sitzung: { id: s.id, ...standVon(s, true), erstellt_am: s.erstellt_am } });
      } catch (e) {
        if (versuch >= 5 || !/UNIQUE/.test(String(e))) throw e;
      }
    }
  });

  app.get('/api/sitzungen', async (req) => {
    const t = lehrkraft(req);
    return { sitzungen: (await repo.sitzungenDerKlasse(t.k)).map((s) => ({ id: s.id, ...standVon(s, true), erstellt_am: s.erstellt_am })) };
  });

  app.post('/api/freigabe', async (req) => {
    const t = lehrkraft(req);
    const b = lies(z.object({ sitzung: SitzungId, freigabe: z.string().min(1).max(40) }), req.body);
    const s = await sitzungDerKlasse(t.k, b.sitzung);
    if (!phasenFuer(s.art).includes(b.freigabe)) throw new HttpFehler(400, 'phase_ungueltig', `Phase „${b.freigabe}“ gehört nicht zu dieser Stunde.`);
    await repo.setzeFreigabe(s.id, b.freigabe);
    const neu = { ...s, freigabe: b.freigabe };
    bus.veroeffentliche({ art: 'stand', klasseId: s.klasse_id, sitzungId: s.id, daten: standVon(neu, false) });
    // Die Freigabe ändert den nächsten Schritt aller Kinder.
    for (const alias of await repo.beigetreteneAliasse(s.id)) await veroeffentlicheLive(neu, alias);
    return standVon(neu, true);
  });

  app.patch('/api/teilnehmer/:alias/einwilligung', async (req) => {
    const t = lehrkraft(req);
    const { alias } = lies(z.object({ alias: Alias }), req.params);
    const { consent_research } = lies(z.object({ consent_research: z.boolean() }), req.body);
    if (!(await repo.setzeEinwilligung(t.k, alias, consent_research, jetzt()))) throw new HttpFehler(404, 'alias_unbekannt', 'Alias nicht gefunden.');
    return mitHinweis({ alias, consent_research });
  });

  // Widerruf/vorzeitige Löschung eines Kindes (03 §10, 04 §7): entfernt Teilnehmer, Beitritte, Ereignisse und Antworten.
  // Danach ist der Alias unbekannt; ein Tablet mit Restdaten bekommt beim Upload 403 `fremder_alias`.
  app.delete('/api/teilnehmer/:alias', async (req) => {
    const t = lehrkraft(req);
    const { alias } = lies(z.object({ alias: Alias }), req.params);
    const r = await repo.loescheKind(t.k, alias, { jetzt: jetzt(), ausgeloestDurch: 'lehrkraft' });
    if (!r) throw new HttpFehler(404, 'alias_unbekannt', 'Alias nicht gefunden.');
    return mitHinweis({ alias, geloescht: true });
  });

  app.get('/api/cockpit/teilnehmer', async (req) => {
    const t = lehrkraft(req);
    return mitHinweis({ teilnehmer: (await repo.teilnehmerDerKlasse(t.k)).map((x) => ({ alias: x.alias, consent_research: x.consent_research })) });
  });

  app.get('/api/cockpit/live', async (req) => {
    const t = lehrkraft(req);
    const s = await sitzungDerKlasse(t.k, lies(SitzungQuery, req.query).sitzung);
    const [zeilen, klasse] = await Promise.all([liveZeilen(repo, inhalte, s), repo.teilnehmerDerKlasse(t.k)]);
    return mitHinweis({ stand: standVon(s, true), anzahl_klasse: klasse.length, beigetreten: zeilen.length, teilnehmer: zeilen });
  });

  app.get('/api/cockpit/klassenergebnis', async (req) => {
    const t = lehrkraft(req);
    const s = await sitzungDerKlasse(t.k, lies(SitzungQuery, req.query).sitzung);
    return mitHinweis(await klassenAuswertung(repo, inhalte, s));
  });

  app.get('/api/cockpit/profil/:alias', async (req) => {
    const t = lehrkraft(req);
    const { alias } = lies(z.object({ alias: Alias }), req.params);
    if (!(await repo.teilnehmer(t.k, alias))) throw new HttpFehler(404, 'alias_unbekannt', 'Alias nicht gefunden.');
    return mitHinweis(await einzelprofil(repo, inhalte, t.k, alias));
  });

  // ---- Kind ---------------------------------------------------------------

  app.post(
    '/api/beitritt',
    { config: { rateLimit: { max: config.rateLimit.beitritt, timeWindow: '1 minute', hook: 'preHandler', keyGenerator: (r: FastifyRequest) => `${r.ip}/${(r.body as { alias?: unknown } | undefined)?.alias ?? ''}` } } },
    async (req) => {
      const b = lies(z.object({ sitzungscode: z.string().min(1).max(32), alias: Alias }), req.body);
      const s = await repo.sitzungNachCode(normalisiereCode(b.sitzungscode));
      const unbekannt = new HttpFehler(404, 'beitritt_unbekannt', 'Sitzungscode oder Alias unbekannt.');
      if (!s) throw unbekannt;
      const tn = await repo.beitreten({
        sitzungId: s.id,
        klasseId: s.klasse_id,
        alias: b.alias,
        rotationFuer: rotationFuerBeitritt,
        neuerSeed,
        jetzt: jetzt(),
      });
      if (!tn || !tn.rotation || tn.seed === null) throw unbekannt;
      const exp = Math.floor(Date.now() / 1000) + config.kindTokenSekunden;
      const evs = await repo.ereignisse({ sitzungIds: sitzungsIds(s), alias: tn.alias });
      const eigene = evs.filter((e) => e.sitzung === s.id).map((e) => e.client_seq);
      await veroeffentlicheLive(s, tn.alias);
      return {
        token: erzeugeToken(config.tokenSecret, { r: 'kind', k: s.klasse_id, s: s.id, a: tn.alias, exp }),
        laeuft_ab_am: new Date(exp * 1000).toISOString(),
        teilnehmer: { alias: tn.alias, rotation: tn.rotation, seed: tn.seed },
        sitzung: { id: s.id, art: s.art, bezug_sitzung_id: s.bezug_sitzung_id },
        stand: standVon(s, false),
        // Resume (03 §6.3): eigene Ereignisse dieses Kindes aus dieser (und bei Folgestunde der Haupt-)Sitzung.
        resume: {
          ...bestaetigung(eigene),
          naechste_seq: eigene.length ? Math.max(...eigene) + 1 : 0,
          ereignisse: evs.map(ohneEmpfang),
        },
      };
    },
  );

  app.post(
    '/api/ereignisse',
    { config: { rateLimit: { max: config.rateLimit.ereignisse, timeWindow: '1 minute', keyGenerator: (r: FastifyRequest) => `${r.ip}/${r.headers.authorization ?? ''}` } } },
    async (req) => {
      const t = kind(req);
      const { ereignisse: roh } = lies(z.object({ ereignisse: z.array(z.unknown()).min(1).max(MAX_BATCH) }), req.body);
      // Alles oder nichts: ein ungültiges Ereignis lässt den ganzen Batch scheitern, es wird nichts gespeichert.
      const events: EventEnvelope[] = roh.map((r, index) => {
        try {
          const ev = parseEvent(r);
          if (!payloadSchemaFor(ev.modul, ev.typ)) throw new HttpFehler(400, 'unbekannter_typ', `Unbekannter Ereignistyp „${ev.modul}/${ev.typ}“.`, { index });
          if (JSON.stringify(ev.payload).length > MAX_PAYLOAD_BYTES) throw new HttpFehler(400, 'payload_zu_gross', 'Payload zu groß.', { index });
          return ev;
        } catch (e) {
          if (e instanceof HttpFehler) throw e;
          if (e instanceof ZodError) throw new HttpFehler(400, 'ungueltiges_ereignis', `Ereignis ${index} ist ungültig.`, { index, details: issues(e) });
          throw e;
        }
      });
      const sitzungen = new Map<string, SitzungRow>();
      for (const id of new Set(events.map((e) => e.sitzung))) {
        const s = await repo.sitzung(id);
        if (!s || s.klasse_id !== t.k) throw new HttpFehler(403, 'fremde_sitzung', 'Ereignis gehört nicht zu einer Sitzung dieser Klasse.', { sitzung: id });
        sitzungen.set(id, s);
      }
      const teilnehmer = new Map((await repo.teilnehmerDerKlasse(t.k)).map((x) => [x.alias, x]));
      for (const e of events) if (!teilnehmer.has(e.teilnehmer_alias)) throw new HttpFehler(403, 'fremder_alias', 'Alias gehört nicht zur Klasse der Sitzung.', { alias: e.teilnehmer_alias });

      const cache = new Map();
      const res = await repo.speichereEreignisse(
        events.map((ereignis) => ({ ereignis, antwort: antwortAusEreignis(ereignis, teilnehmer, inhalte, cache) })),
        jetzt(),
      );
      const paare = new Map<string, { sitzung: string; alias: string }>();
      for (const e of events) paare.set(`${e.sitzung}/${e.teilnehmer_alias}`, { sitzung: e.sitzung, alias: e.teilnehmer_alias });
      const bestaetigt = [];
      for (const p of paare.values()) bestaetigt.push({ ...p, ...bestaetigung(await repo.seqs(p.sitzung, p.alias)) });
      if (res.neu.length > 0) {
        const neu = new Set(res.neu);
        const betroffen = new Map(events.filter((e) => neu.has(e.id)).map((e) => [`${e.sitzung}/${e.teilnehmer_alias}`, e]));
        for (const e of betroffen.values()) await veroeffentlicheLive(sitzungen.get(e.sitzung)!, e.teilnehmer_alias);
      }
      return { gespeichert: res.neu.length, bereits_vorhanden: res.vorhanden.length, gespeichert_ids: res.neu, bereits_vorhanden_ids: res.vorhanden, bestaetigung: bestaetigt };
    },
  );

  // ---- Stand und Live-Kanal ----------------------------------------------

  const sitzungFuerToken = async (t: TokenInhalt, id: string | undefined): Promise<SitzungRow> => {
    if (t.r === 'kind') {
      if (id && id !== t.s) throw new HttpFehler(403, 'fremde_sitzung', 'Dieses Token gilt für eine andere Sitzung.');
      const s = await repo.sitzung(t.s);
      if (!s) throw new HttpFehler(404, 'sitzung_unbekannt', 'Sitzung nicht gefunden.');
      return s;
    }
    return sitzungDerKlasse(t.k, id);
  };

  app.get('/api/stand', async (req) => {
    const t = bearer(req);
    if (!t) throw new HttpFehler(401, 'nicht_angemeldet', 'Anmeldung erforderlich.');
    const s = await sitzungFuerToken(t, lies(SitzungQuery, req.query).sitzung);
    return standVon(s, t.r === 'lehrkraft');
  });

  app.get('/api/events', async (req: FastifyRequest, reply: FastifyReply) => {
    // EventSource kann keine Header setzen; deshalb ist hier zusätzlich `?token=` erlaubt.
    const t = bearer(req, true);
    if (!t) throw new HttpFehler(401, 'nicht_angemeldet', 'Anmeldung erforderlich.');
    const s = await sitzungFuerToken(t, lies(SitzungQuery, req.query).sitzung);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { ...reply.getHeaders(), 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' } as Record<string, string>);
    const senden = (ereignis: string, daten: unknown) => res.write(`event: ${ereignis}\ndata: ${JSON.stringify(daten)}\n\n`);
    offeneStroeme.add(res);
    const abmelden = bus.abonnieren({ klasseId: s.klasse_id, sitzungId: s.id, rolle: t.r, senden });
    const takt = setInterval(() => res.write(': ping\n\n'), 20_000);
    takt.unref();
    res.write('retry: 3000\n\n');
    senden('stand', standVon(s, false));
    req.raw.on('close', () => {
      clearInterval(takt);
      abmelden();
      offeneStroeme.delete(res);
    });
  });

  app.addHook('onClose', async () => {
    bus.schliesseAlle();
    for (const r of offeneStroeme) r.end();
    if (eigenesRepo) repo.schliessen();
  });

  return app;
}
