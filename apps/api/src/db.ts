import Database from 'better-sqlite3';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONEN = fileURLToPath(new URL('../migrations/', import.meta.url));

/** Öffnet die SQLite-Datenbank (`:memory:` erlaubt) und wendet alle ausstehenden nummerierten Migrationen an. */
export function oeffneDb(pfad: string, migrationsDir: string = MIGRATIONEN): Database.Database {
  if (pfad !== ':memory:') mkdirSync(dirname(pfad), { recursive: true });
  const db = new Database(pfad);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migriere(db, migrationsDir);
  return db;
}

export function migriere(db: Database.Database, dir: string): string[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrationen (version INTEGER PRIMARY KEY, name TEXT NOT NULL, angewendet_am TEXT NOT NULL)');
  const angewendet = new Set((db.prepare('SELECT version FROM schema_migrationen').all() as { version: number }[]).map((r) => r.version));
  const dateien = readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();
  const neu: string[] = [];
  for (const datei of dateien) {
    const version = Number(datei.slice(0, 3));
    if (angewendet.has(version)) continue;
    const sql = readFileSync(`${dir}/${datei}`, 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrationen (version, name, angewendet_am) VALUES (?, ?, ?)').run(version, datei, new Date().toISOString());
    })();
    neu.push(datei);
  }
  return neu;
}
