import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { EventEnvelope, Rotation } from '@lerntyp/shared';
import type { Repo } from './repo';
import type { AntwortRow, Art, EreignisRow, ExportLogRow, KlasseRow, LoeschAusloeser, SitzungRow, TeilnehmerRow } from './types';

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
  constructor(readonly db: Database.Database) {}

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

  async ping(): Promise<void> {
    const r = this.db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
    if (r?.ok !== 1) throw new Error('Datenbank antwortet nicht.');
  }

  async klassen(): Promise<KlasseRow[]> {
    return this.db.prepare('SELECT * FROM klasse ORDER BY erstellt_am, rowid').all() as KlasseRow[];
  }

  async faelligeKlassen(heute: string): Promise<KlasseRow[]> {
    return this.db.prepare('SELECT * FROM klasse WHERE loeschdatum IS NOT NULL AND loeschdatum <= ? ORDER BY loeschdatum, rowid').all(heute) as KlasseRow[];
  }

  async forschungsDaten(klasseId: string) {
    const kinder = (this.db.prepare('SELECT * FROM teilnehmer WHERE klasse_id = ? AND consent_research = 1 ORDER BY alias').all(klasseId) as TeilnehmerDb[]).map(alsTeilnehmer);
    const sitzungen = await this.sitzungenDerKlasse(klasseId);
    const rows = this.db
      .prepare(
        `SELECT e.* FROM ereignis e
         JOIN sitzung s ON s.id = e.sitzung_id
         JOIN teilnehmer t ON t.klasse_id = s.klasse_id AND t.alias = e.teilnehmer_alias
         WHERE s.klasse_id = ? AND t.consent_research = 1
         ORDER BY e.zeitstempel, e.client_seq, e.rowid`,
      )
      .all(klasseId) as EreignisDb[];
    const ereignisse = rows.map(({ sitzung_id, payload, ...rest }) => ({ ...rest, sitzung: sitzung_id, payload: JSON.parse(payload) as Record<string, unknown> }));
    return { kinder, sitzungen, ereignisse };
  }

  async forschungsStand(klasseId: string): Promise<string | null> {
    const r = this.db
      .prepare(
        `SELECT MAX(e.empfangen_am) AS ereignis, MAX(t.consent_gesetzt_am) AS einwilligung FROM ereignis e
         JOIN sitzung s ON s.id = e.sitzung_id
         JOIN teilnehmer t ON t.klasse_id = s.klasse_id AND t.alias = e.teilnehmer_alias
         WHERE s.klasse_id = ? AND t.consent_research = 1`,
      )
      .get(klasseId) as { ereignis: string | null; einwilligung: string | null };
    if (!r.ereignis) return null;
    return r.einwilligung && r.einwilligung > r.ereignis ? r.einwilligung : r.ereignis;
  }

  async letzterExport(klasseId: string): Promise<string | null> {
    const r = this.db.prepare('SELECT MAX(zeitpunkt) AS z FROM export_log WHERE klasse_id = ?').get(klasseId) as { z: string | null };
    return r.z;
  }

  async schreibeExportLog(e: Omit<ExportLogRow, 'id'>): Promise<void> {
    this.db
      .prepare('INSERT INTO export_log (id, durch, zeitpunkt, klasse_id, klasse_bezeichnung, anzahl_kinder, anzahl_ereignisse, dateien) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), e.durch, e.zeitpunkt, e.klasse_id, e.klasse_bezeichnung, e.anzahl_kinder, e.anzahl_ereignisse, e.dateien);
  }

  async loescheKlasse(klasseId: string, p: { jetzt: string; ausgeloestDurch: LoeschAusloeser; ohneExport: boolean }) {
    return this.db.transaction((): { kinder: number; ereignisse: number } | null => {
      const k = this.db.prepare('SELECT * FROM klasse WHERE id = ?').get(klasseId) as KlasseRow | undefined;
      if (!k) return null;
      const n = (sql: string) => (this.db.prepare(sql).get(klasseId) as { n: number }).n;
      const kinder = n('SELECT COUNT(*) AS n FROM teilnehmer WHERE klasse_id = ?');
      const ereignisse = n('SELECT COUNT(*) AS n FROM ereignis WHERE sitzung_id IN (SELECT id FROM sitzung WHERE klasse_id = ?)');
      // Explizit in Abhängigkeitsreihenfolge (die Fremdschlüssel kaskadieren zusätzlich).
      const sitz = '(SELECT id FROM sitzung WHERE klasse_id = ?)';
      this.db.prepare(`DELETE FROM antwort WHERE sitzung_id IN ${sitz}`).run(klasseId);
      this.db.prepare(`DELETE FROM ereignis WHERE sitzung_id IN ${sitz}`).run(klasseId);
      this.db.prepare(`DELETE FROM beitritt WHERE sitzung_id IN ${sitz}`).run(klasseId);
      this.db.prepare('DELETE FROM sitzung WHERE klasse_id = ?').run(klasseId);
      this.db.prepare('DELETE FROM teilnehmer WHERE klasse_id = ?').run(klasseId);
      this.db.prepare('DELETE FROM klasse WHERE id = ?').run(klasseId);
      this.db
        .prepare('INSERT INTO loesch_log (id, zeitpunkt, art, klasse_id, klasse_bezeichnung, ausgeloest_durch, ohne_export, anzahl_kinder, anzahl_ereignisse) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), p.jetzt, 'klasse', k.id, k.name_intern, p.ausgeloestDurch, p.ohneExport ? 1 : 0, kinder, ereignisse);
      return { kinder, ereignisse };
    })();
  }

  async loescheKind(klasseId: string, alias: string, p: { jetzt: string; ausgeloestDurch: LoeschAusloeser }) {
    return this.db.transaction((): { ereignisse: number } | null => {
      const t = this.db.prepare('SELECT id FROM teilnehmer WHERE klasse_id = ? AND alias = ?').get(klasseId, alias) as { id: string } | undefined;
      const k = this.db.prepare('SELECT name_intern FROM klasse WHERE id = ?').get(klasseId) as { name_intern: string | null } | undefined;
      if (!t || !k) return null;
      const sitz = '(SELECT id FROM sitzung WHERE klasse_id = ?)';
      const ereignisse = (this.db.prepare(`SELECT COUNT(*) AS n FROM ereignis WHERE teilnehmer_alias = ? AND sitzung_id IN ${sitz}`).get(alias, klasseId) as { n: number }).n;
      this.db.prepare(`DELETE FROM antwort WHERE teilnehmer_alias = ? AND sitzung_id IN ${sitz}`).run(alias, klasseId);
      this.db.prepare(`DELETE FROM ereignis WHERE teilnehmer_alias = ? AND sitzung_id IN ${sitz}`).run(alias, klasseId);
      this.db.prepare('DELETE FROM beitritt WHERE teilnehmer_id = ?').run(t.id);
      this.db.prepare('DELETE FROM teilnehmer WHERE id = ?').run(t.id);
      // Im Protokoll steht bewusst kein Alias.
      this.db
        .prepare('INSERT INTO loesch_log (id, zeitpunkt, art, klasse_id, klasse_bezeichnung, ausgeloest_durch, ohne_export, anzahl_kinder, anzahl_ereignisse) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)')
        .run(randomUUID(), p.jetzt, 'kind', klasseId, k.name_intern, p.ausgeloestDurch, ereignisse);
      return { ereignisse };
    })();
  }

  schliessen(): void {
    this.db.close();
  }
}

export type { Art };
