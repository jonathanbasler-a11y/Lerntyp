import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { pruefeZugangscode } from '../src/auth';
import { legeKlasseAn } from '../src/cli/klasse-anlegen';
import { oeffneDb } from '../src/db';
import { SqliteRepo } from '../src/repo-sqlite';
import { inhalte } from './helpers';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'lerntyp-api-'));
  dirs.push(d);
  return d;
};
/** Alle Bytes aller Dateien des Verzeichnisses (Datenbank, WAL, SHM). */
const rohBytes = (d: string) => readdirSync(d).map((f) => readFileSync(join(d, f)).toString('latin1')).join('\n');

describe('klasse:anlegen', () => {
  it('speichert nur den scrypt-Hash des Zugangscodes und erzeugt Aliasse Tier-NN', async () => {
    const dir = tmp();
    const repo = new SqliteRepo(oeffneDb(join(dir, 'test.sqlite')));
    const r = await legeKlasseAn(repo, { name: '4a', aliasse: 24, tiere: inhalte.tiere });
    repo.schliessen();
    expect(r.aliasse).toHaveLength(24);
    expect(new Set(r.aliasse).size).toBe(24);
    for (const a of r.aliasse) expect(a).toMatch(/^[A-ZÄÖÜ][a-zäöüß]+-\d{2}$/);
    const db = new Database(join(dir, 'test.sqlite'), { readonly: true });
    const klasse = db.prepare('SELECT * FROM klasse').get() as { id: string; zugangscode_hash: string; name_intern: string };
    db.close();
    expect(klasse.name_intern).toBe('4a');
    expect(klasse.zugangscode_hash).toMatch(/^scrypt\$\d+\$/);
    expect(pruefeZugangscode(r.zugangscode, klasse.zugangscode_hash)).toBe(true);
    expect(pruefeZugangscode('AAAA-BBBB-CCCC-DDDD', klasse.zugangscode_hash)).toBe(false);
    // Weder der Code noch sein Geheimnisteil stehen irgendwo in den Datenbankdateien.
    const geheim = r.zugangscode.replaceAll('-', '').slice(4);
    const bytes = rohBytes(dir);
    expect(bytes).not.toContain(r.zugangscode);
    expect(bytes).not.toContain(geheim);
  });

  it('die CLI gibt den Code einmal aus und speichert nur den Hash', () => {
    const dir = tmp();
    const wurzel = resolve(import.meta.dirname, '../../..');
    const out = execFileSync('npx', ['tsx', 'apps/api/src/cli/klasse-anlegen.ts', '--name', '4a', '--aliasse', '12'], {
      cwd: wurzel,
      env: { ...process.env, LERNTYP_DB_PATH: join(dir, 'cli.sqlite') },
      encoding: 'utf8',
    });
    const code = /\b([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(out)?.[1];
    expect(code).toBeDefined();
    expect((out.match(new RegExp(code!, 'g')) ?? []).length).toBe(1);
    const db = new Database(join(dir, 'cli.sqlite'), { readonly: true });
    expect((db.prepare('SELECT COUNT(*) AS n FROM teilnehmer').get() as { n: number }).n).toBe(12);
    const hash = (db.prepare('SELECT zugangscode_hash AS h FROM klasse').get() as { h: string }).h;
    db.close();
    expect(pruefeZugangscode(code!, hash)).toBe(true);
    expect(rohBytes(dir)).not.toContain(code!.replaceAll('-', '').slice(4));
  }, 60000);

  it('wendet Migrationen genau einmal an', () => {
    const dir = tmp();
    const pfad = join(dir, 'm.sqlite');
    oeffneDb(pfad).close();
    const db = oeffneDb(pfad);
    expect((db.prepare('SELECT COUNT(*) AS n FROM schema_migrationen').get() as { n: number }).n).toBe(readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).length);
    db.close();
  });
});
