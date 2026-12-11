import type Database from 'better-sqlite3';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';

/** Datenbank-Sicherungen (03 §8): SQLite-Online-Backup mit Aufbewahrungsfrist; Wiederherstellung aus einer Sicherung. */

const MUSTER = /^lerntyp-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.sqlite$/;
const TAG_MS = 24 * 3600 * 1000;

const stempel = (d: Date): string => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

export const sicherungsName = (jetzt: Date): string => `lerntyp-${stempel(jetzt)}.sqlite`;

/** Zeitpunkt aus dem Dateinamen (nicht aus mtime, damit Kopien/Restores die Frist nicht verlängern); `null` für fremde Dateien. */
export function sicherungsZeit(datei: string): Date | null {
  const m = MUSTER.exec(datei);
  if (!m) return null;
  return new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!));
}

/** Legt eine konsistente Sicherung an (`better-sqlite3 .backup()`, auch bei laufender API). Rückgabe: Pfad. */
export async function erstelleSicherung(db: Database.Database, dir: string, jetzt: Date = new Date()): Promise<string> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ziel = join(dir, sicherungsName(jetzt));
  if (existsSync(ziel)) throw new Error(`${ziel} existiert bereits.`);
  await db.backup(ziel);
  chmodSync(ziel, 0o600);
  return ziel;
}

/** Entfernt Sicherungen, die älter als `tage` Tage sind. Daher verschwinden gelöschte Daten spätestens nach dieser Frist auch aus den Sicherungen. */
export function raeumeSicherungenAuf(dir: string, tage: number, jetzt: Date = new Date()): string[] {
  if (!existsSync(dir)) return [];
  const grenze = jetzt.getTime() - tage * TAG_MS;
  const entfernt: string[] = [];
  for (const datei of readdirSync(dir)) {
    const z = sicherungsZeit(datei);
    if (z && z.getTime() < grenze) {
      rmSync(join(dir, datei), { force: true });
      entfernt.push(datei);
    }
  }
  return entfernt;
}

export function listeSicherungen(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((f) => MUSTER.test(f)).sort() : [];
}

/**
 * Stellt die Datenbank aus einer Sicherung wieder her. Die API muss dabei gestoppt sein; die laufende Datenbankdatei (samt WAL/SHM) wird ersetzt.
 * Die Sicherung wird vorher geprüft (Integrität, Schema-Tabelle).
 */
export function stelleWiederHer(sicherung: string, dbPfad: string): void {
  if (!existsSync(sicherung)) throw new Error(`Sicherung ${sicherung} nicht gefunden.`);
  const pruef = new BetterSqlite3(sicherung, { readonly: true });
  try {
    const ok = pruef.pragma('integrity_check', { simple: true });
    if (ok !== 'ok') throw new Error(`Sicherung ist beschädigt (integrity_check: ${String(ok)}).`);
    pruef.prepare('SELECT COUNT(*) FROM schema_migrationen').get();
  } finally {
    pruef.close();
  }
  mkdirSync(dirname(dbPfad), { recursive: true });
  const tmp = `${dbPfad}.restore-tmp`;
  copyFileSync(sicherung, tmp);
  chmodSync(tmp, 0o600);
  for (const endung of ['-wal', '-shm']) rmSync(`${dbPfad}${endung}`, { force: true });
  renameSync(tmp, dbPfad);
}
