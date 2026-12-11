import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Writable } from 'node:stream';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { neuerSeed, rotationFuerBeitritt } from '@lerntyp/shared';
import { buildApp } from '../src/app';
import { zufallsZeichen } from '../src/auth';
import { legeKlasseAn } from '../src/cli/klasse-anlegen';
import { ladeConfig } from '../src/config';
import { oeffneDb } from '../src/db';
import { antwortAusEreignis, phasenFuer } from '../src/fachlich';
import { exportOffen, exportiereForschung, findeKlasse, loescheFaellige, loescheKlasse, KeineEinwilligungFehler } from '../src/lebenszyklus';
import { starteTagesplaner } from '../src/planer';
import { SqliteRepo } from '../src/repo-sqlite';
import { erstelleSicherung, listeSicherungen, raeumeSicherungenAuf, stelleWiederHer } from '../src/sicherung';
import { VERSION } from '../src/version';
import { auth, GEHEIMNIS, inhalte, neuesSystem, sofortTestEreignisse } from './helpers';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'lerntyp-p5-'));
  dirs.push(d);
  return d;
};

const VERGANGEN = new Date(Date.now() - 3600_000);

interface Fixture {
  klasseId: string;
  aliasse: string[];
  sitzungen: string[];
}

/** Klasse mit Haupt- und Folgestunde, allen Kindern beigetreten, Sofort-Test-Ereignissen und Antwort-Sicht; `einwilligung` = Anzahl einwilligender Kinder. */
async function fuelle(repo: SqliteRepo, name: string, kinder: number, einwilligung: number, loeschdatum: string | null = null): Promise<Fixture> {
  const k = await legeKlasseAn(repo, { name, aliasse: kinder, tiere: inhalte.tiere, loeschdatum });
  const jetzt = VERGANGEN.toISOString();
  const haupt = await repo.sitzungAnlegen({ id: randomUUID(), code: zufallsZeichen(6), jetzt, klasseId: k.klasseId, art: 'haupt', bezugSitzungId: null, freigabe: phasenFuer('haupt')[0]! });
  const folge = await repo.sitzungAnlegen({ id: randomUUID(), code: zufallsZeichen(6), jetzt, klasseId: k.klasseId, art: 'folge', bezugSitzungId: haupt.id, freigabe: phasenFuer('folge')[0]! });
  for (const [i, alias] of k.aliasse.entries()) {
    const t = await repo.beitreten({ sitzungId: haupt.id, klasseId: k.klasseId, alias, rotationFuer: rotationFuerBeitritt, neuerSeed, jetzt });
    await repo.beitreten({ sitzungId: folge.id, klasseId: k.klasseId, alias, rotationFuer: rotationFuerBeitritt, neuerSeed, jetzt });
    if (i < einwilligung) await repo.setzeEinwilligung(k.klasseId, alias, true, jetzt);
    const evs = sofortTestEreignisse(haupt.id, alias, t!.rotation!, t!.seed!, 'bild');
    const alle = new Map((await repo.teilnehmerDerKlasse(k.klasseId)).map((x) => [x.alias, x]));
    const cache = new Map();
    await repo.speichereEreignisse(
      evs.map((ereignis) => ({ ereignis, antwort: antwortAusEreignis(ereignis, alle, inhalte, cache) })),
      jetzt,
    );
  }
  return { klasseId: k.klasseId, aliasse: k.aliasse, sitzungen: [haupt.id, folge.id] };
}

const KLASSEN_TABELLEN: Record<string, string> = {
  klasse: 'id = ?',
  sitzung: 'klasse_id = ?',
  teilnehmer: 'klasse_id = ?',
  beitritt: 'sitzung_id IN (SELECT id FROM sitzung WHERE klasse_id = ?)',
  ereignis: 'sitzung_id IN (SELECT id FROM sitzung WHERE klasse_id = ?)',
  antwort: 'sitzung_id IN (SELECT id FROM sitzung WHERE klasse_id = ?)',
};
const PROTOKOLL_TABELLEN = ['export_log', 'loesch_log', 'schema_migrationen'];

const zaehleKlasse = (db: Database.Database, klasseId: string) =>
  Object.fromEntries(Object.entries(KLASSEN_TABELLEN).map(([t, w]) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${w}`).get(klasseId) as { n: number }).n]));
const zaehleAlles = (db: Database.Database) =>
  Object.fromEntries(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map(({ name }) => [name, (db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get() as { n: number }).n]),
  );

describe('Löschung (03 §10, 04 §7)', () => {
  it('jede Tabelle ist entweder klassengebunden oder ein Protokoll (neue Tabelle ⇒ Test und Löschung ergänzen)', () => {
    const db = oeffneDb(':memory:');
    const namen = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name).sort();
    expect(namen).toEqual([...Object.keys(KLASSEN_TABELLEN), ...PROTOKOLL_TABELLEN].sort());
    db.close();
  });

  it('entfernt eine Klasse in allen Tabellen vollständig und lässt eine andere unberührt', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const a = await fuelle(repo, '4a', 8, 0);
    const b = await fuelle(repo, '4b', 6, 3);
    const vorherA = zaehleKlasse(repo.db, a.klasseId);
    const vorherB = zaehleKlasse(repo.db, b.klasseId);
    for (const n of Object.values(vorherA)) expect(n).toBeGreaterThan(0);

    const r = await loescheKlasse(repo, (await findeKlasse(repo, '4a')), { ohneExport: false, ausgeloestDurch: 'cli' });
    expect(r).toMatchObject({ klasse: '4a', kinder: 8, ohneExport: false });
    expect(r.ereignisse).toBe(vorherA['ereignis']);

    expect(Object.values(zaehleKlasse(repo.db, a.klasseId)).every((n) => n === 0)).toBe(true);
    expect(zaehleKlasse(repo.db, b.klasseId)).toEqual(vorherB);
    // Insgesamt bleibt nichts außer Klasse B (und Protokollen) übrig.
    const alles = zaehleAlles(repo.db);
    for (const t of Object.keys(KLASSEN_TABELLEN)) expect(alles[t]).toBe(vorherB[t]);

    const log = repo.db.prepare('SELECT * FROM loesch_log').all() as Record<string, unknown>[];
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ art: 'klasse', klasse_bezeichnung: '4a', anzahl_kinder: 8, ohne_export: 0, ausgeloest_durch: 'cli' });
    for (const alias of a.aliasse) expect(JSON.stringify(log)).not.toContain(alias);
  });

  it('entfernt nur die Daten des einen Kindes', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const f = await fuelle(repo, '4a', 5, 5);
    const g = await fuelle(repo, '4b', 3, 0);
    const vorherG = zaehleKlasse(repo.db, g.klasseId);
    const vorher = zaehleKlasse(repo.db, f.klasseId);
    const [weg, ...rest] = f.aliasse;
    const eigene = (repo.db.prepare('SELECT COUNT(*) AS n FROM ereignis WHERE teilnehmer_alias = ?').get(weg) as { n: number }).n;
    expect(eigene).toBeGreaterThan(0);

    const r = await repo.loescheKind(f.klasseId, weg!, { jetzt: new Date().toISOString(), ausgeloestDurch: 'lehrkraft' });
    expect(r).toEqual({ ereignisse: eigene });

    const nachher = zaehleKlasse(repo.db, f.klasseId);
    expect(nachher['teilnehmer']).toBe(vorher['teilnehmer']! - 1);
    expect(nachher['ereignis']).toBe(vorher['ereignis']! - eigene);
    expect(nachher['beitritt']).toBe(vorher['beitritt']! - 2); // Haupt- und Folgestunde
    expect(nachher['sitzung']).toBe(vorher['sitzung']);
    expect(nachher['klasse']).toBe(1);
    for (const t of ['ereignis', 'antwort']) expect((repo.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE teilnehmer_alias = ?`).get(weg) as { n: number }).n).toBe(0);
    for (const alias of rest) expect((repo.db.prepare('SELECT COUNT(*) AS n FROM ereignis WHERE teilnehmer_alias = ?').get(alias) as { n: number }).n).toBe(eigene);
    expect(zaehleKlasse(repo.db, g.klasseId)).toEqual(vorherG);
    expect(await repo.loescheKind(f.klasseId, weg!, { jetzt: '', ausgeloestDurch: 'cli' })).toBeNull();
    expect(JSON.stringify(repo.db.prepare('SELECT * FROM loesch_log').all())).not.toContain(weg!);
  });

  it('Lehrkraft-Endpunkt DELETE /api/teilnehmer/:alias löscht das Kind; danach ist der Alias unbekannt', async () => {
    const sys = await neuesSystem({ aliasse: 6 });
    const token = await sys.lehrkraftToken();
    const s = await sys.neueSitzung('haupt', token);
    const [alias, anderes] = sys.aliasse;
    const kind = await sys.beitritt(s.code, alias!);
    const ev = sofortTestEreignisse(s.id, alias!, kind.teilnehmer.rotation, kind.teilnehmer.seed, 'wort');
    expect((await sys.app.inject({ method: 'POST', url: '/api/ereignisse', headers: auth(kind.token), payload: { ereignisse: ev } })).statusCode).toBe(200);

    expect((await sys.app.inject({ method: 'DELETE', url: `/api/teilnehmer/${alias}` })).statusCode).toBe(401);
    expect((await sys.app.inject({ method: 'DELETE', url: `/api/teilnehmer/${alias}`, headers: auth(kind.token) })).statusCode).toBe(403);
    const res = await sys.app.inject({ method: 'DELETE', url: `/api/teilnehmer/${alias}`, headers: auth(token) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ alias, geloescht: true });
    expect((await sys.app.inject({ method: 'DELETE', url: `/api/teilnehmer/${alias}`, headers: auth(token) })).statusCode).toBe(404);
    expect((await sys.app.inject({ method: 'POST', url: '/api/beitritt', payload: { sitzungscode: s.code, alias } })).statusCode).toBe(404);
    expect((await sys.app.inject({ method: 'POST', url: '/api/ereignisse', headers: auth(kind.token), payload: { ereignisse: ev } })).statusCode).toBe(403);
    expect((await sys.repo.teilnehmerDerKlasse(sys.klasseId)).map((t) => t.alias)).not.toContain(alias);
    expect((await sys.repo.teilnehmerDerKlasse(sys.klasseId)).map((t) => t.alias)).toContain(anderes);
    await sys.app.close();
  });
});

describe('Löschjob: Export vor Löschung', () => {
  it('löscht fällige Klassen, lässt künftige stehen und verweigert ohne Export', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const ohneEinwilligung = await fuelle(repo, 'frei', 4, 0, '2020-01-01');
    const mit = await fuelle(repo, 'mit', 4, 2, '2020-01-01');
    const spaeter = await fuelle(repo, 'spaeter', 4, 2, '2999-01-01');

    const r1 = await loescheFaellige(repo, { ohneExport: false, ausgeloestDurch: 'job' });
    expect(r1.geloescht.map((g) => g.klasse)).toEqual(['frei']);
    expect(r1.abgelehnt).toHaveLength(1);
    expect(r1.abgelehnt[0]).toMatchObject({ klasse: 'mit' });
    expect(r1.abgelehnt[0]!.grund).toContain('Export');
    expect(zaehleKlasse(repo.db, ohneEinwilligung.klasseId)['klasse']).toBe(0);
    expect(zaehleKlasse(repo.db, mit.klasseId)['klasse']).toBe(1);
    expect(zaehleKlasse(repo.db, spaeter.klasseId)['klasse']).toBe(1);

    const ziel = tmp();
    await exportiereForschung(repo, inhalte, { klasse: await findeKlasse(repo, 'mit'), zielDir: ziel, durch: 'Test' });
    const r2 = await loescheFaellige(repo, { ohneExport: false, ausgeloestDurch: 'job' });
    expect(r2.geloescht.map((g) => g.klasse)).toEqual(['mit']);
    expect(r2.geloescht[0]!.ohneExport).toBe(false);
    expect(zaehleKlasse(repo.db, mit.klasseId)['klasse']).toBe(0);
    expect(zaehleKlasse(repo.db, spaeter.klasseId)['klasse']).toBe(1);
    // Das Export-Protokoll überlebt die Löschung (Nachweis).
    expect((repo.db.prepare('SELECT COUNT(*) AS n FROM export_log WHERE klasse_id = ?').get(mit.klasseId) as { n: number }).n).toBe(1);
  });

  it('neue Daten nach dem Export sperren die Löschung erneut', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const f = await fuelle(repo, '4a', 3, 3, '2020-01-01');
    const klasse = await findeKlasse(repo, '4a');
    await exportiereForschung(repo, inhalte, { klasse, zielDir: tmp(), durch: 'Test' });
    expect(await exportOffen(repo, f.klasseId)).toBe(false);
    const alias = f.aliasse[0]!;
    const t = (await repo.teilnehmer(f.klasseId, alias))!;
    const [neu] = sofortTestEreignisse(f.sitzungen[1]!, alias, t.rotation!, t.seed!, 'bild', 100);
    await repo.speichereEreignisse([{ ereignis: neu!, antwort: null }], new Date(Date.now() + 5000).toISOString());
    expect(await exportOffen(repo, f.klasseId)).toBe(true);
    const r = await loescheFaellige(repo, { ohneExport: false, ausgeloestDurch: 'job' });
    expect(r.geloescht).toHaveLength(0);
    expect(r.abgelehnt).toHaveLength(1);
  });

  it('--ohne-export löscht trotzdem und vermerkt die Übergehung im Löschprotokoll', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const f = await fuelle(repo, '4a', 4, 2, '2020-01-01');
    const r = await loescheFaellige(repo, { ohneExport: true, ausgeloestDurch: 'cli' });
    expect(r.geloescht).toHaveLength(1);
    expect(r.geloescht[0]!.ohneExport).toBe(true);
    expect(zaehleKlasse(repo.db, f.klasseId)['klasse']).toBe(0);
    expect(repo.db.prepare('SELECT art, ohne_export, ausgeloest_durch FROM loesch_log').all()).toEqual([{ art: 'klasse', ohne_export: 1, ausgeloest_durch: 'cli' }]);
  });

  it('mit --ohne-export, aber vorhandenem Export, wird keine Übergehung protokolliert', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    await fuelle(repo, '4a', 4, 2, '2020-01-01');
    await exportiereForschung(repo, inhalte, { klasse: await findeKlasse(repo, '4a'), zielDir: tmp(), durch: 'Test' });
    await loescheFaellige(repo, { ohneExport: true, ausgeloestDurch: 'cli' });
    expect((repo.db.prepare('SELECT ohne_export FROM loesch_log').get() as { ohne_export: number }).ohne_export).toBe(0);
  });

  it('Tagesplaner löscht fällige Klassen, legt eine Sicherung an und räumt alte auf', async () => {
    const dir = tmp();
    const repo = new SqliteRepo(oeffneDb(join(dir, 'db.sqlite')));
    const f = await fuelle(repo, '4a', 3, 0, '2020-01-01');
    const backups = join(dir, 'backups');
    const alt = join(backups, 'lerntyp-20200101-000000.sqlite');
    await erstelleSicherung(repo.db, backups, new Date('2020-01-01T00:00:00Z'));
    const zeilen: string[] = [];
    const planer = starteTagesplaner({ repo, backupDir: backups, backupTage: 7, log: (z) => zeilen.push(z) });
    await planer.tageslauf();
    planer.stoppen();
    expect(zaehleKlasse(repo.db, f.klasseId)['klasse']).toBe(0);
    expect(existsSync(alt)).toBe(false);
    expect(listeSicherungen(backups)).toHaveLength(1);
    expect(zeilen.join('\n')).toContain('Sicherung angelegt');
    repo.schliessen();
  });
});

describe('Forschungsexport', () => {
  it('enthält nur einwilligende Kinder, keine Direktidentifikatoren, und schreibt das Export-Protokoll', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    const f = await fuelle(repo, '4a', 6, 3);
    const einwilligend = f.aliasse.slice(0, 3);
    const nicht = f.aliasse.slice(3);
    const ziel = join(tmp(), 'export');
    const r = await exportiereForschung(repo, inhalte, { klasse: await findeKlasse(repo, '4a'), zielDir: ziel, durch: 'Dr. Beispiel' });
    expect(r.anzahlKinder).toBe(3);
    expect(readdirSync(ziel).sort()).toEqual(['forschung_ereignisse.csv', 'forschung_kinder.csv']);

    const ereignisse = readFileSync(join(ziel, 'forschung_ereignisse.csv'), 'utf8');
    const kinder = readFileSync(join(ziel, 'forschung_kinder.csv'), 'utf8');
    const zeilenE = ereignisse.trim().split('\n');
    const kopf = zeilenE[0]!.split(',');
    expect(kopf.slice(0, 6)).toEqual(['forschungs_id', 'sitzung_art', 'sitzung_nr', 'modul', 'typ', 'relative_ms']);
    for (const spalte of kopf) expect(spalte).not.toMatch(/alias|name|ip|zeitstempel|empfangen|sitzung_id|ereignis_id|seed/i);
    // Zeilen: nur Ereignisse der einwilligenden Kinder.
    const erwartet = (repo.db.prepare(`SELECT COUNT(*) AS n FROM ereignis WHERE teilnehmer_alias IN (${einwilligend.map(() => '?').join(',')})`).get(...einwilligend) as { n: number }).n;
    expect(zeilenE.length - 1).toBe(erwartet);
    expect(r.anzahlEreignisse).toBe(erwartet);
    expect(new Set(zeilenE.slice(1).map((z) => z.split(',')[0])).size).toBe(3);
    expect(kinder.trim().split('\n')).toHaveLength(4);

    // Nirgends ein Alias, eine Datenbank-ID, ein Zeitstempel oder ein Name.
    const alles = `${ereignisse}\n${kinder}`;
    for (const alias of f.aliasse) expect(alles).not.toContain(alias);
    for (const t of inhalte.tiere) expect(alles).not.toContain(`${t}-`);
    for (const id of [...f.sitzungen, f.klasseId, ...(repo.db.prepare('SELECT id FROM ereignis').all() as { id: string }[]).map((x) => x.id)]) expect(alles).not.toContain(id);
    expect(alles).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    expect(alles).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(nicht.length).toBe(3);
    // Forschungs-IDs sind UUIDs; die abgeleiteten Werte stehen im Kinder-File.
    expect(zeilenE[1]!.split(',')[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(kinder.split('\n')[0]).toContain('vorliebe_gruppe');
    expect(kinder.split('\n')[0]).toContain('sofort_bild_korrigiert');

    // Export-Protokoll.
    const log = repo.db.prepare('SELECT * FROM export_log').all() as { durch: string; klasse_bezeichnung: string; anzahl_kinder: number; anzahl_ereignisse: number; dateien: string; zeitpunkt: string }[];
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ durch: 'Dr. Beispiel', klasse_bezeichnung: '4a', anzahl_kinder: 3, anzahl_ereignisse: erwartet });
    const hashes = JSON.parse(log[0]!.dateien) as { datei: string; sha256: string }[];
    for (const h of hashes) expect(createHash('sha256').update(readFileSync(join(ziel, h.datei))).digest('hex')).toBe(h.sha256);
    for (const alias of f.aliasse) expect(JSON.stringify(log)).not.toContain(alias);
  });

  it('vergibt je Export neue zufällige Forschungs-IDs; die Zuordnung wird nirgends gespeichert', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    await fuelle(repo, '4a', 4, 4);
    const klasse = await findeKlasse(repo, '4a');
    const a = tmp();
    const b = tmp();
    await exportiereForschung(repo, inhalte, { klasse, zielDir: a, durch: 'x' });
    await exportiereForschung(repo, inhalte, { klasse, zielDir: b, durch: 'x' });
    const ids = (d: string) => new Set(readFileSync(join(d, 'forschung_kinder.csv'), 'utf8').trim().split('\n').slice(1).map((z) => z.split(',')[0]));
    for (const id of ids(a)) expect(ids(b).has(id!)).toBe(false);
    // Auch kein Seed (würde Exporte verknüpfen).
    expect(readFileSync(join(a, 'forschung_ereignisse.csv'), 'utf8')).not.toMatch(/seed/);
    expect(JSON.stringify(repo.db.prepare('SELECT * FROM export_log').all())).not.toContain([...ids(a)][0]!);
  });

  it('verweigert ohne einwilligendes Kind, ohne etwas zu schreiben, und ohne --durch', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    await fuelle(repo, '4a', 4, 0);
    const klasse = await findeKlasse(repo, '4a');
    const ziel = join(tmp(), 'leer');
    await expect(exportiereForschung(repo, inhalte, { klasse, zielDir: ziel, durch: 'x' })).rejects.toBeInstanceOf(KeineEinwilligungFehler);
    expect(existsSync(ziel)).toBe(false);
    expect((repo.db.prepare('SELECT COUNT(*) AS n FROM export_log').get() as { n: number }).n).toBe(0);
    await repo.setzeEinwilligung(klasse.id, (await repo.teilnehmerDerKlasse(klasse.id))[0]!.alias, true, new Date().toISOString());
    await expect(exportiereForschung(repo, inhalte, { klasse, zielDir: ziel, durch: ' ' })).rejects.toThrow('--durch');
    expect(existsSync(ziel)).toBe(false);
  });

  it('überschreibt keine vorhandene Exportdatei', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    await fuelle(repo, '4a', 3, 3);
    const klasse = await findeKlasse(repo, '4a');
    const ziel = tmp();
    await exportiereForschung(repo, inhalte, { klasse, zielDir: ziel, durch: 'x' });
    await expect(exportiereForschung(repo, inhalte, { klasse, zielDir: ziel, durch: 'x' })).rejects.toThrow('existiert bereits');
    expect((repo.db.prepare('SELECT COUNT(*) AS n FROM export_log').get() as { n: number }).n).toBe(1);
  });
});

describe('Sicherung und Wiederherstellung', () => {
  it('Backup → Löschen → Restore ergibt dieselben Zeilenzahlen', async () => {
    const dir = tmp();
    const pfad = join(dir, 'db.sqlite');
    const repo = new SqliteRepo(oeffneDb(pfad));
    await fuelle(repo, '4a', 6, 3);
    await fuelle(repo, '4b', 5, 0);
    const vorher = zaehleAlles(repo.db);
    expect(vorher['ereignis']).toBeGreaterThan(0);
    const datei = await erstelleSicherung(repo.db, join(dir, 'backups'));
    await loescheKlasse(repo, await findeKlasse(repo, '4a'), { ohneExport: true, ausgeloestDurch: 'cli' });
    await repo.loescheKind((await findeKlasse(repo, '4b')).id, (await repo.teilnehmerDerKlasse((await findeKlasse(repo, '4b')).id))[0]!.alias, { jetzt: '', ausgeloestDurch: 'cli' });
    expect(zaehleAlles(repo.db)['klasse']).toBe(1);
    repo.schliessen();

    stelleWiederHer(datei, pfad);
    const danach = oeffneDb(pfad);
    expect(zaehleAlles(danach)).toEqual(vorher);
    danach.close();
  });

  it('Restore verweigert eine beschädigte Sicherung und lässt die Datenbank unverändert', async () => {
    const dir = tmp();
    const pfad = join(dir, 'db.sqlite');
    const repo = new SqliteRepo(oeffneDb(pfad));
    await fuelle(repo, '4a', 3, 0);
    repo.schliessen();
    const kaputt = join(dir, 'kaputt.sqlite');
    writeFileSync(kaputt, 'das ist keine Datenbank');
    expect(() => stelleWiederHer(kaputt, pfad)).toThrow();
    expect(() => stelleWiederHer(join(dir, 'fehlt.sqlite'), pfad)).toThrow('nicht gefunden');
    const db = oeffneDb(pfad);
    expect(zaehleAlles(db)['klasse']).toBe(1);
    db.close();
  });

  it('Aufbewahrung: Sicherungen älter als N Tage werden entfernt, andere Dateien bleiben', () => {
    const dir = tmp();
    const jetzt = new Date('2027-03-10T12:00:00Z');
    const namen = ['lerntyp-20270301-020000.sqlite', 'lerntyp-20270302-020000.sqlite', 'lerntyp-20270303-120000.sqlite', 'lerntyp-20270309-020000.sqlite', 'lerntyp-20270310-020000.sqlite'];
    for (const n of namen) writeFileSync(join(dir, n), 'x');
    writeFileSync(join(dir, 'notizen.txt'), 'x');
    // Eine frisch kopierte alte Sicherung (mtime neu) wird trotzdem nach dem Namen beurteilt.
    utimesSync(join(dir, namen[0]!), jetzt, jetzt);
    const weg = raeumeSicherungenAuf(dir, 7, jetzt);
    expect(weg.sort()).toEqual(['lerntyp-20270301-020000.sqlite', 'lerntyp-20270302-020000.sqlite']);
    expect(readdirSync(dir).sort()).toEqual(['lerntyp-20270303-120000.sqlite', 'lerntyp-20270309-020000.sqlite', 'lerntyp-20270310-020000.sqlite', 'notizen.txt']);
    expect(raeumeSicherungenAuf(join(dir, 'gibtsnicht'), 7, jetzt)).toEqual([]);
  });
});

describe('Betrieb', () => {
  it('Health prüft die Datenbank und nennt die Version', async () => {
    const app = await buildApp({ config: { dbPath: ':memory:', tokenSecret: GEHEIMNIS } });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok', version: VERSION });
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
    await app.close();
  });

  it('Health meldet 503, wenn die Datenbank nicht antwortet', async () => {
    const repo = new SqliteRepo(oeffneDb(':memory:'));
    repo.ping = async () => {
      throw new Error('kaputt');
    };
    const app = await buildApp({ repo, config: { dbPath: ':memory:', tokenSecret: GEHEIMNIS } });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'fehler', db: 'fehler' });
    await app.close();
  });

  it('Logs enthalten weder IP-Adressen noch Header noch Token noch Aliasse', async () => {
    const zeilen: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, cb) {
        zeilen.push(String(chunk));
        cb();
      },
    });
    const sys = await neuesSystem({ aliasse: 3, config: { logLevel: 'info', trustProxy: true } });
    await sys.app.close();
    const app = await buildApp({ repo: sys.repo, inhalte, logStream: stream, config: { dbPath: ':memory:', tokenSecret: GEHEIMNIS, logLevel: 'info', trustProxy: true } });
    const login = await app.inject({ method: 'POST', url: '/api/lehrkraft/anmeldung', payload: { zugangscode: sys.zugangscode }, remoteAddress: '203.0.113.77', headers: { 'x-forwarded-for': '198.51.100.9', 'user-agent': 'Mozilla/geheim' } });
    const token = login.json().token as string;
    const alias = sys.aliasse[0]!;
    await app.inject({ method: 'GET', url: `/api/cockpit/profil/${alias}?x=1`, headers: { ...auth(token), 'x-forwarded-for': '198.51.100.9' }, remoteAddress: '203.0.113.77' });
    await app.inject({ method: 'GET', url: `/api/stand?token=${token}`, remoteAddress: '203.0.113.77' });
    await app.close();
    const log = zeilen.join('');
    expect(log.length).toBeGreaterThan(0);
    expect(log).toContain('/api/lehrkraft/anmeldung');
    for (const verboten of ['203.0.113.77', '198.51.100.9', '127.0.0.1', 'Mozilla', token, sys.zugangscode, alias, 'authorization', 'remoteAddress', 'hostname']) expect(log).not.toContain(verboten);
  });
});

describe('Konfiguration und CLI', () => {
  it('LERNTYP_SCHULJAHRESENDE, Backup-Standardwerte und Prüfung', () => {
    const c = ladeConfig({ LERNTYP_SCHULJAHRESENDE: '2027-07-30', LERNTYP_DB_PATH: '/x/db.sqlite', LERNTYP_BACKUP_TAGE: '14' });
    expect(c).toMatchObject({ schuljahresende: '2027-07-30', backupDir: '/x/backups', backupTage: 14, planer: true, logLevel: 'silent' });
    expect(ladeConfig({}).backupTage).toBe(7);
    expect(ladeConfig({}).schuljahresende).toBeNull();
    expect(ladeConfig({ LERNTYP_PLANER: '0' }).planer).toBe(false);
    expect(() => ladeConfig({ LERNTYP_SCHULJAHRESENDE: '30.07.2027' })).toThrow('JJJJ-MM-TT');
  });

  const wurzel = resolve(import.meta.dirname, '../../..');
  const cli = (skript: string, args: string[], env: Record<string, string>) =>
    spawnSync('npx', ['tsx', `apps/api/src/cli/${skript}.ts`, ...args], { cwd: wurzel, env: { ...process.env, ...env }, encoding: 'utf8' });

  it('klasse:anlegen übernimmt LERNTYP_SCHULJAHRESENDE als Löschdatum; die Lösch-CLIs arbeiten auf der Datei-Datenbank', () => {
    const dir = tmp();
    const env = { LERNTYP_DB_PATH: join(dir, 'cli.sqlite'), LERNTYP_BACKUP_DIR: join(dir, 'b') };
    execFileSync('npx', ['tsx', 'apps/api/src/cli/klasse-anlegen.ts', '--name', '4a', '--aliasse', '6'], { cwd: wurzel, env: { ...process.env, ...env, LERNTYP_SCHULJAHRESENDE: '2020-07-31' }, encoding: 'utf8' });
    execFileSync('npx', ['tsx', 'apps/api/src/cli/klasse-anlegen.ts', '--name', '4b', '--aliasse', '6', '--loeschdatum', '2999-01-01'], { cwd: wurzel, env: { ...process.env, ...env, LERNTYP_SCHULJAHRESENDE: '2020-07-31' }, encoding: 'utf8' });
    const db = oeffneDb(join(dir, 'cli.sqlite'));
    expect(db.prepare('SELECT name_intern AS n, loeschdatum AS d FROM klasse ORDER BY name_intern').all()).toEqual([
      { n: '4a', d: '2020-07-31' },
      { n: '4b', d: '2999-01-01' },
    ]);
    db.close();

    const ex = cli('export-forschung', ['--klasse', '4a', '--ziel', join(dir, 'ex'), '--durch', 'T'], env);
    expect(ex.status).toBe(1);
    expect(ex.stderr).toContain('kein Kind mit Einwilligung');
    expect(existsSync(join(dir, 'ex'))).toBe(false);

    const bk = cli('backup', [], env);
    expect(bk.status, bk.stderr).toBe(0);
    expect(listeSicherungen(join(dir, 'b'))).toHaveLength(1);

    const job = cli('loeschen-faellige', [], env);
    expect(job.status, job.stderr).toBe(0);
    expect(job.stdout).toContain('Gelöscht: Klasse 4a');
    const nach = oeffneDb(join(dir, 'cli.sqlite'));
    expect((nach.prepare('SELECT name_intern AS n FROM klasse').all() as { n: string }[]).map((r) => r.n)).toEqual(['4b']);
    nach.close();

    const alias = (() => {
      const d = oeffneDb(join(dir, 'cli.sqlite'));
      const a = (d.prepare('SELECT alias FROM teilnehmer LIMIT 1').get() as { alias: string }).alias;
      d.close();
      return a;
    })();
    const kind = cli('loeschen-kind', ['--klasse', '4b', '--alias', alias], env);
    expect(kind.status, kind.stderr).toBe(0);
    const klasse = cli('loeschen-klasse', ['--klasse', '4b'], env);
    expect(klasse.status, klasse.stderr).toBe(0);

    const restoreOhneJa = cli('restore', [join(dir, 'b', listeSicherungen(join(dir, 'b'))[0]!)], env);
    expect(restoreOhneJa.status).toBe(1);
    const restore = cli('restore', [join(dir, 'b', listeSicherungen(join(dir, 'b'))[0]!), '--ja'], env);
    expect(restore.status, restore.stderr).toBe(0);
    const zurueck = oeffneDb(join(dir, 'cli.sqlite'));
    expect((zurueck.prepare('SELECT COUNT(*) AS n FROM klasse').get() as { n: number }).n).toBe(2);
    zurueck.close();
  }, 120000);
});
