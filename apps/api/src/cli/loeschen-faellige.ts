import { parseArgs } from 'node:util';
import { ladeConfig } from '../config';
import { oeffneDb } from '../db';
import { loescheFaellige } from '../lebenszyklus';
import { SqliteRepo } from '../repo-sqlite';
import { alsCli } from './gemeinsam';

// Löscht alle Klassen mit loeschdatum <= heute (03 §10). Klassen mit einwilligenden Kindern ohne Export danach bleiben stehen.
async function main(): Promise<number> {
  const { values } = parseArgs({ options: { 'ohne-export': { type: 'boolean', default: false } } });
  const repo = new SqliteRepo(oeffneDb(ladeConfig().dbPath));
  try {
    const r = await loescheFaellige(repo, { ohneExport: values['ohne-export'] === true, ausgeloestDurch: 'cli' });
    for (const g of r.geloescht) console.log(`Gelöscht: Klasse ${g.klasse} (${g.kinder} Kinder, ${g.ereignisse} Ereignisse)${g.ohneExport ? ' – OHNE Export (im Löschprotokoll vermerkt)' : ''}.`);
    for (const a of r.abgelehnt) console.error(`NICHT gelöscht: Klasse ${a.klasse}: ${a.grund}`);
    if (r.geloescht.length === 0 && r.abgelehnt.length === 0) console.log('Keine Klasse fällig.');
    return r.abgelehnt.length > 0 ? 1 : 0;
  } finally {
    repo.schliessen();
  }
}

alsCli(import.meta.url, main);
