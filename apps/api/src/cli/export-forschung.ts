import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ladeConfig } from '../config';
import { ladeInhalte } from '../daten';
import { oeffneDb } from '../db';
import { exportiereForschung, findeKlasse } from '../lebenszyklus';
import { SqliteRepo } from '../repo-sqlite';
import { alsCli, pflicht } from './gemeinsam';

// Forschungsexport (03 §10): nur einwilligende Kinder, Alias → zufällige Forschungs-ID, Export-Protokoll in der Datenbank.
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { klasse: { type: 'string' }, ziel: { type: 'string' }, durch: { type: 'string' } } });
  const config = ladeConfig();
  const repo = new SqliteRepo(oeffneDb(config.dbPath));
  try {
    const klasse = await findeKlasse(repo, pflicht(values.klasse, 'klasse'));
    const r = await exportiereForschung(repo, ladeInhalte(config.dataDir), { klasse, zielDir: resolve(pflicht(values.ziel, 'ziel')), durch: pflicht(values.durch, 'durch') });
    console.log(`Export der Klasse ${klasse.name_intern ?? klasse.id}: ${r.anzahlKinder} Kinder, ${r.anzahlEreignisse} Ereignisse → ${r.zielDir}`);
    for (const d of r.dateien) console.log(`  ${d.datei}  sha256 ${d.sha256}`);
    console.log('Die Zuordnung Alias ↔ Forschungs-ID wird nicht gespeichert. Export-Protokoll geschrieben.');
  } finally {
    repo.schliessen();
  }
}

alsCli(import.meta.url, main);
