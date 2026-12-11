import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ladeConfig } from '../config';
import { stelleWiederHer } from '../sicherung';
import { alsCli } from './gemeinsam';

// Stellt die Datenbank aus einer Sicherung wieder her. Die API MUSS vorher gestoppt sein; ersetzt LERNTYP_DB_PATH.
async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ options: { ja: { type: 'boolean', default: false } }, allowPositionals: true });
  const datei = positionals[0];
  if (!datei) throw new Error('Aufruf: npm run restore -- <sicherung.sqlite> --ja');
  const config = ladeConfig();
  if (!values.ja) {
    throw new Error(`Das ersetzt die Datenbank ${resolve(config.dbPath)} durch ${resolve(datei)}; Änderungen seit der Sicherung gehen verloren. API vorher stoppen. Mit --ja bestätigen.`);
  }
  stelleWiederHer(resolve(datei), resolve(config.dbPath));
  console.log(`Datenbank ${config.dbPath} aus ${datei} wiederhergestellt. API wieder starten.`);
  console.log('Hinweis: Eine wiederhergestellte Sicherung kann bereits gelöschte Daten enthalten; Löschjob/Löschungen danach erneut ausführen (loeschen:faellige).');
}

alsCli(import.meta.url, main);
