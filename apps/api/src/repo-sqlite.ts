import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { EventEnvelope, Rotation } from '@lerntyp/shared';
import type { Repo } from './repo';
import type { AntwortRow, Art, EreignisRow, KlasseRow, SitzungRow, TeilnehmerRow } from './types';

interface TeilnehmerDb {
  id: string;
  klasse_id: string;
  alias: string;
  rotation: Rotation | null;
  seed: number | null;
  consent_research: number;
  consent_gesetzt_am: string | null;
}
const alsTeilnehmer = (r: TeilnehmerDb): TeilnehmerRow => ({
  id: r.id,
  klasse_id: r.klasse_id,
  alias: r.alias,
  rotation: r.rotation,
  seed: r.seed,
  consent_research: r.consent_research === 1,
  consent_gesetzt_am: r.consent_gesetzt_am,
});

interface EreignisDb extends Omit<EreignisRow, 'sitzung' | 'payload'> {
  sitzung_id: string;
  payload: string;
}

export class SqliteRepo implements Repo {
  constructor(private readonly db: Database.Database) {}

  async klasseAnlegen(k: Parameters<Repo['klasseAnlegen']>[0], aliasse: readonly string[]): Promise<void> {
    const jetzt = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare('INSERT INTO klasse (id, name_intern, zugangscode_hash, schuljahr, loeschdatum, erstellt_am) VALUES (?, ?, ?, ?, ?, ?)')
        .run(k.id, k.nameIntern, k.zugangscodeHash, k.schuljahr, k.loeschdatum, jetzt);
      const ins = this.db.prepare('INSERT INTO teilnehmer (id, klasse_id, alias, erstellt_am) VALUES (?, ?, ?, ?)');
      for (const alias of aliasse) ins.run(randomUUID(), k.id, alias, jetzt);
    })();
  }

  async klasse(id: string): Promise<KlasseRow | null> {
    return (this.db.prepare('SELECT * FROM klasse WHERE id = ?').get(id) as KlasseRow | undefined) ?? null;
  }

  async sitzungAnlegen(p: Parameters<Repo['sitzungAnlegen']>[0]): Promise<SitzungRow> {
    const bisher = (this.db.prepare('SELECT COUNT(*) AS n FROM teilnehmer WHERE klasse_id = ? AND rotation IS NOT NULL').get(p.klasseId) as { n: number }).n;
    this.db
      .prepare('INSERT INTO sitzung (id, klasse_id, code, art, bezug_sitzung_id, freigabe, join_zaehler, erstellt_am) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, p.klasseId, p.code, p.art, p.bezugSitzungId, p.freigabe, bisher, p.jetzt);
    return (await this.sitzung(p.id))!;
  }

  async sitzung(id: string): Promise<SitzungRow | null> {
    return (this.db.prepare('SELECT * FROM sitzung WHERE id = ?').get(id) as SitzungRow | undefined) ?? null;
  }

  async sitzungNachCode(code: string): Promise<SitzungRow | null> {
    return (this.db.prepare('SELECT * FROM sitzung WHERE code = ?').get(code) as SitzungRow | undefined) ?? null;
  }

  async sitzungenDerKlasse(klasseId: string): Promise<SitzungRow[]> {
    return this.db.prepare('SELECT * FROM sitzung WHERE klasse_id = ? ORDER BY erstellt_am, rowid').all(klasseId) as SitzungRow[];
  }

  async setzeFreigabe(sitzungId: string, freigabe: string): Promise<void> {
    this.db.prepare('UPDATE sitzung SET freigabe = ? WHERE id = ?').run(freigabe, sitzungId);
  }

  async teilnehmerDerKlasse(klasseId: string): Promise<TeilnehmerRow[]> {
    return (this.db.prepare('SELECT * FROM teilnehmer WHERE klasse_id = ? ORDER BY alias').all(klasseId) as TeilnehmerDb[]).map(alsTeilnehmer);
  }

  async teilnehmer(klasseId: string, alias: string): Promise<TeilnehmerRow | null> {
    const r = this.db.prepare('SELECT * FROM teilnehmer WHERE klasse_id = ? AND alias = ?').get(klasseId, alias) as TeilnehmerDb | undefined;
    return r ? alsTeilnehmer(r) : null;
  }

  async setzeEinwilligung(klasseId: string, alias: string, wert: boolean, jetzt: string): Promise<boolean> {
    const r = this.db
      .prepare('UPDATE teilnehmer SET consent_research = ?, consent_gesetzt_am = ? WHERE klasse_id = ? AND alias = ?')
      .run(wert ? 1 : 0, jetzt, klasseId, alias);
    return r.changes > 0;
  }

  async beitreten(p: Parameters<Repo['beitreten']>[0]): Promise<TeilnehmerRow | null> {
    return this.db.transaction((): TeilnehmerRow | null => {
      const t = this.db.prepare('SELECT * FROM teilnehmer WHERE klasse_id = ? AND alias = ?').get(p.klasseId, p.alias) as TeilnehmerDb | undefined;
      if (!t) return null;
      if (t.rotation === null) {
        const s = this.db.prepare('SELECT join_zaehler FROM sitzung WHERE id = ?').get(p.sitzungId) as { join_zaehler: number };
        const rotation = p.rotationFuer(s.join_zaehler);
        const seed = p.neuerSeed();
        this.db.prepare('UPDATE sitzung SET join_zaehler = join_zaehler + 1 WHERE id = ?').run(p.sitzungId);
        this.db.prepare('UPDATE teilnehmer SET rotation = ?, seed = ? WHERE id = ?').run(rotation, seed, t.id);
        t.rotation = rotation as Rotation;
        t.seed = seed;
      }
      this.db.prepare('INSERT OR IGNORE INTO beitritt (sitzung_id, teilnehmer_id, beigetreten_am) VALUES (?, ?, ?)').run(p.sitzungId, t.id, p.jetzt);
      return alsTeilnehmer(t);
    })();
  }

  async beigetreteneAliasse(sitzungId: string): Promise<string[]> {
    return (
      this.db
        .prepare('SELECT t.alias FROM beitritt b JOIN teilnehmer t ON t.id = b.teilnehmer_id WHERE b.sitzung_id = ? ORDER BY b.beigetreten_am, t.alias')
        .all(sitzungId) as { alias: string }[]
    ).map((r) => r.alias);
  }

  async speichereEreignisse(
    items: readonly { ereignis: EventEnvelope; antwort: AntwortRow | null }[],
    empfangenAm: string,
  ): Promise<{ neu: string[]; vorhanden: string[] }> {
    const ins = this.db.prepare(
      `INSERT INTO ereignis (id, sitzung_id, teilnehmer_alias, modul, typ, zeitstempel, client_seq, payload, empfangen_am)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    );
    const insAntwort = this.db.prepare(
      `INSERT INTO antwort (id, ereignis_id, sitzung_id, teilnehmer_alias, modul, item_id, bedingung, test, korrekt, rt_ms, versuch)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const neu: string[] = [];
    const vorhanden: string[] = [];
    this.db.transaction(() => {
      for (const { ereignis: e, antwort: a } of items) {
        const r = ins.run(e.id, e.sitzung, e.teilnehmer_alias, e.modul, e.typ, e.zeitstempel, e.client_seq, JSON.stringify(e.payload), empfangenAm);
        if (r.changes === 0) {
          vorhanden.push(e.id);
          continue;
        }
        neu.push(e.id);
        if (a) insAntwort.run(a.id, a.ereignis_id, a.sitzung_id, a.teilnehmer_alias, a.modul, a.item_id, a.bedingung, a.test, a.korrekt === null ? null : a.korrekt ? 1 : 0, a.rt_ms, a.versuch);
      }
    })();
    return { neu, vorhanden };
  }

  async ereignisse(q: { sitzungIds: readonly string[]; alias?: string }): Promise<EreignisRow[]> {
    if (q.sitzungIds.length === 0) return [];
    const platz = q.sitzungIds.map(() => '?').join(',');
    const sql = `SELECT * FROM ereignis WHERE sitzung_id IN (${platz})${q.alias ? ' AND teilnehmer_alias = ?' : ''} ORDER BY zeitstempel, client_seq, rowid`;
    const rows = this.db.prepare(sql).all(...q.sitzungIds, ...(q.alias ? [q.alias] : [])) as EreignisDb[];
    return rows.map(({ sitzung_id, payload, ...rest }) => ({ ...rest, sitzung: sitzung_id, payload: JSON.parse(payload) as Record<string, unknown> }));
  }

  async seqs(sitzungId: string, alias: string): Promise<number[]> {
    return (this.db.prepare('SELECT client_seq FROM ereignis WHERE sitzung_id = ? AND teilnehmer_alias = ? ORDER BY client_seq').all(sitzungId, alias) as { client_seq: number }[]).map((r) => r.client_seq);
  }

  async letzteAktivitaet(sitzungId: string): Promise<Map<string, string>> {
    const rows = this.db.prepare('SELECT teilnehmer_alias AS alias, MAX(empfangen_am) AS zuletzt FROM ereignis WHERE sitzung_id = ? GROUP BY teilnehmer_alias').all(sitzungId) as { alias: string; zuletzt: string }[];
    return new Map(rows.map((r) => [r.alias, r.zuletzt]));
  }

  schliessen(): void {
    this.db.close();
  }
}

export type { Art };
