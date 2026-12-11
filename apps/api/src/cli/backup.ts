import { ladeConfig } from '../config';
import { oeffneDb } from '../db';
import { erstelleSicherung, raeumeSicherungenAuf } from '../sicherung';
import { alsCli } from './gemeinsam';

// Einmalige Sicherung (SQLite-Online-Backup) plus Aufräumen nach LERNTYP_BACKUP_TAGE.
async function main(): Promise<void> {
  const config = ladeConfig();
  const db = oeffneDb(config.dbPath);
  try {
    const datei = await erstelleSicherung(db, config.backupDir);
    const weg = raeumeSicherungenAuf(config.backupDir, config.backupTage);
    console.log(`Sicherung: ${datei}`);
    console.log(`${weg.length} Sicherung(en) älter als ${config.backupTage} Tage entfernt.`);
  } finally {
    db.close();
  }
}

alsCli(import.meta.url, main);
