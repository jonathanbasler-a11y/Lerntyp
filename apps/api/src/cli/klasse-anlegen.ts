import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { erzeugeAliasse } from '../aliasse';
import { hashZugangscode, neuerZugangscode } from '../auth';
import { ladeConfig } from '../config';
import { ladeInhalte } from '../daten';
import { oeffneDb } from '../db';
import type { Repo } from '../repo';
import { SqliteRepo } from '../repo-sqlite';

export interface KlasseAngelegt {
  klasseId: string;
  /** Klartext-Zugangscode: nur hier, einmalig; in der Datenbank steht nur der Hash. */
  zugangscode: string;
  aliasse: string[];
}

export async function legeKlasseAn(repo: Repo, p: { name: string | null; aliasse: number; tiere: readonly string[]; schuljahr?: string | null; loeschdatum?: string | null }): Promise<KlasseAngelegt> {
  const { klasseId, code } = neuerZugangscode();
  const aliasse = erzeugeAliasse(p.tiere, p.aliasse);
  await repo.klasseAnlegen({ id: klasseId, nameIntern: p.name, zugangscodeHash: hashZugangscode(code), schuljahr: p.schuljahr ?? null, loeschdatum: p.loeschdatum ?? null }, aliasse);
  return { klasseId, zugangscode: code, aliasse };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      aliasse: { type: 'string', default: '24' },
      schuljahr: { type: 'string' },
      loeschdatum: { type: 'string' },
    },
  });
  const config = ladeConfig();
  const n = Number(values.aliasse);
  if (values.loeschdatum && !/^\d{4}-\d{2}-\d{2}$/.test(values.loeschdatum)) throw new Error('--loeschdatum muss JJJJ-MM-TT sein');
  const repo = new SqliteRepo(oeffneDb(config.dbPath));
  const r = await legeKlasseAn(repo, { name: values.name ?? null, aliasse: n, tiere: ladeInhalte(config.dataDir).tiere, schuljahr: values.schuljahr ?? null, loeschdatum: values.loeschdatum ?? config.schuljahresende });
  repo.schliessen();
  console.log(`Klasse ${values.name ?? r.klasseId} angelegt (Datenbank: ${config.dbPath}).`);
  console.log(`\nZugangscode der Lehrkraft (wird nur jetzt angezeigt, bitte sicher notieren):\n\n  ${r.zugangscode}\n`);
  console.log(`Aliasse (${r.aliasse.length}):\n  ${r.aliasse.join('\n  ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
