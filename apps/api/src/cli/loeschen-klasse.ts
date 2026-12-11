import { parseArgs } from 'node:util';
import { ladeConfig } from '../config';
import { oeffneDb } from '../db';
import { findeKlasse, loescheKlasse } from '../lebenszyklus';
import { SqliteRepo } from '../repo-sqlite';
import { alsCli, pflicht } from './gemeinsam';

// Vorzeitige Löschung einer ganzen Klasse (03 §10). Gleiche Sperre „Export vor Löschung“ wie der Löschjob.
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { klasse: { type: 'string' }, 'ohne-export': { type: 'boolean', default: false } } });
  const repo = new SqliteRepo(oeffneDb(ladeConfig().dbPath));
  try {
    const klasse = await findeKlasse(repo, pflicht(values.klasse, 'klasse'));
    const g = await loescheKlasse(repo, klasse, { ohneExport: values['ohne-export'] === true, ausgeloestDurch: 'cli' });
    console.log(`Gelöscht: Klasse ${g.klasse} (${g.kinder} Kinder, ${g.ereignisse} Ereignisse)${g.ohneExport ? ' – OHNE Export (im Löschprotokoll vermerkt)' : ''}.`);
    console.log('Hinweis: Sicherungen enthalten die Daten noch bis zum Ablauf der Aufbewahrungsfrist (LERNTYP_BACKUP_TAGE).');
  } finally {
    repo.schliessen();
  }
}

alsCli(import.meta.url, main);
