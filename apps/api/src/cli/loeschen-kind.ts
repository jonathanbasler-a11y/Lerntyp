import { parseArgs } from 'node:util';
import { ladeConfig } from '../config';
import { oeffneDb } from '../db';
import { findeKlasse } from '../lebenszyklus';
import { SqliteRepo } from '../repo-sqlite';
import { alsCli, pflicht } from './gemeinsam';

// Widerruf/vorzeitige Löschung eines Kindes (04 §7): entfernt dessen Serverdaten. Kein Export-Schutz (ein Widerruf muss immer wirken).
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { klasse: { type: 'string' }, alias: { type: 'string' } } });
  const repo = new SqliteRepo(oeffneDb(ladeConfig().dbPath));
  try {
    const klasse = await findeKlasse(repo, pflicht(values.klasse, 'klasse'));
    const r = await repo.loescheKind(klasse.id, pflicht(values.alias, 'alias'), { jetzt: new Date().toISOString(), ausgeloestDurch: 'cli' });
    if (!r) throw new Error('Alias in dieser Klasse nicht gefunden.');
    console.log(`Gelöscht: ein Kind der Klasse ${klasse.name_intern ?? klasse.id} (${r.ereignisse} Ereignisse).`);
    console.log('Hinweis: Ein bereits erfolgter Export enthält das Kind unter einer Forschungs-ID, die nicht zugeordnet werden kann; Export neu erzeugen und den alten löschen (04 §7).');
  } finally {
    repo.schliessen();
  }
}

alsCli(import.meta.url, main);
