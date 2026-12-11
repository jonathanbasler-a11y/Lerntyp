import type { FastifyInstance } from 'fastify';
import { PHASEN_STUNDE, testSequenz, type EventEnvelope } from '@lerntyp/shared';
import { buildApp } from '../src/app';
import { ladeConfig, type Config } from '../src/config';
import { ladeInhalte } from '../src/daten';
import { oeffneDb } from '../src/db';
import { SqliteRepo } from '../src/repo-sqlite';
import { legeKlasseAn } from '../src/cli/klasse-anlegen';

export const GEHEIMNIS = 'test-geheimnis-test-geheimnis-123';
export const inhalte = ladeInhalte(ladeConfig().dataDir);

export interface System {
  app: FastifyInstance;
  repo: SqliteRepo;
  klasseId: string;
  zugangscode: string;
  aliasse: string[];
  lehrkraftToken(): Promise<string>;
  neueSitzung(art?: 'haupt' | 'folge', token?: string): Promise<{ id: string; code: string; freigabe: string }>;
  beitritt(code: string, alias: string): Promise<{ token: string; teilnehmer: { alias: string; rotation: 'ROT1' | 'ROT2' | 'ROT3'; seed: number }; resume: { naechste_seq: number; bestaetigt_bis: number; ereignisse: EventEnvelope[] } }>;
  freigabe(token: string, sitzung: string, freigabe: string): Promise<void>;
}

export async function neuesSystem(opt: { aliasse?: number; config?: Partial<Config> } = {}): Promise<System> {
  const repo = new SqliteRepo(oeffneDb(':memory:'));
  const klasse = await legeKlasseAn(repo, { name: '4a', aliasse: opt.aliasse ?? 30, tiere: inhalte.tiere });
  const app = await buildApp({
    repo,
    inhalte,
    config: { dbPath: ':memory:', tokenSecret: GEHEIMNIS, rateLimit: { global: 100000, anmeldung: 100000, beitritt: 100000, ereignisse: 100000 }, ...opt.config },
  });
  const lehrkraftToken = async () => {
    const r = await app.inject({ method: 'POST', url: '/api/lehrkraft/anmeldung', payload: { zugangscode: klasse.zugangscode } });
    if (r.statusCode !== 200) throw new Error(`Anmeldung fehlgeschlagen: ${r.body}`);
    return r.json().token as string;
  };
  return {
    app,
    repo,
    klasseId: klasse.klasseId,
    zugangscode: klasse.zugangscode,
    aliasse: klasse.aliasse,
    lehrkraftToken,
    async neueSitzung(art = 'haupt', token) {
      const t = token ?? (await lehrkraftToken());
      const r = await app.inject({ method: 'POST', url: '/api/sitzung', headers: { authorization: `Bearer ${t}` }, payload: { art } });
      if (r.statusCode !== 201) throw new Error(`Sitzung: ${r.body}`);
      return r.json().sitzung;
    },
    async beitritt(code, alias) {
      const r = await app.inject({ method: 'POST', url: '/api/beitritt', payload: { sitzungscode: code, alias } });
      if (r.statusCode !== 200) throw new Error(`Beitritt: ${r.statusCode} ${r.body}`);
      return r.json();
    },
    async freigabe(token, sitzung, freigabe) {
      const r = await app.inject({ method: 'POST', url: '/api/freigabe', headers: { authorization: `Bearer ${token}` }, payload: { sitzung, freigabe } });
      if (r.statusCode !== 200) throw new Error(`Freigabe: ${r.body}`);
    },
  };
}

let zaehler = 0;
export function ereignis(sitzung: string, alias: string, seq: number, modul: EventEnvelope['modul'], typ: string, payload: Record<string, unknown> = {}): EventEnvelope {
  return {
    id: `ev-${++zaehler}-${Math.random().toString(36).slice(2)}`,
    sitzung,
    teilnehmer_alias: alias,
    modul,
    typ,
    zeitstempel: new Date(Date.UTC(2027, 0, 1, 9, 0, seq)).toISOString(),
    client_seq: seq,
    payload,
  };
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` });

/** Ein Kind beantwortet den Sofort-Test vollständig und richtig (V4 = Vermutung). */
export function sofortTestEreignisse(sitzung: string, alias: string, rotation: 'ROT1' | 'ROT2' | 'ROT3', seed: number, vermutung: 'wort' | 'bild' | 'bild_wort', startSeq = 0): EventEnvelope[] {
  let seq = startSeq;
  const evs = [
    ereignis(sitzung, alias, seq++, 'lerndetektive', 'vorliebe_beantwortet', { item_id: 'V4', antwort: vermutung, rt_ms: 900 }),
  ];
  for (const e of testSequenz(inhalte.lerndetektive, rotation, seed, 'sofort')) {
    evs.push(ereignis(sitzung, alias, seq++, 'lerndetektive', 'antwort_abgegeben', { item_id: e.item_id, test: 'sofort', alt: e.alt, antwort: e.alt ? 'dabei' : 'nicht_dabei', rt_ms: 1200, position: e.position }));
  }
  return evs;
}

export const ERGEBNIS_PHASE: string = PHASEN_STUNDE[PHASEN_STUNDE.indexOf('ergebnis')]!;
