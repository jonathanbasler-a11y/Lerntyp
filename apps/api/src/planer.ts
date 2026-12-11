import { loescheFaellige } from './lebenszyklus';
import type { Repo } from './repo';
import type { SqliteRepo } from './repo-sqlite';
import { erstelleSicherung, raeumeSicherungenAuf } from './sicherung';

export interface PlanerOptionen {
  repo: SqliteRepo;
  backupDir: string;
  backupTage: number;
  /** Protokollzeile (ohne personenbezogene Daten). */
  log?: (zeile: string) => void;
  /** Wie oft geprüft wird, ob der Tageslauf fällig ist (Standard: stündlich). */
  prueftaktMs?: number;
}

/**
 * Tageslauf (03 §10, §8): erst fällige Klassen löschen (nie ohne Export), dann Sicherung anlegen und alte Sicherungen entfernen.
 * Rückgabe: `stoppen`. Läuft einmal je UTC-Kalendertag, der erste Lauf kurz nach dem Start.
 */
export function starteTagesplaner(opt: PlanerOptionen): { stoppen(): void; tageslauf(jetzt?: Date): Promise<void> } {
  const log = opt.log ?? (() => undefined);
  let letzterTag: string | null = null;
  let laeuft = false;
  const tageslauf = async (jetzt: Date = new Date()): Promise<void> => {
    if (laeuft) return;
    laeuft = true;
    try {
      const r = await loescheFaellige(opt.repo as Repo, { ohneExport: false, ausgeloestDurch: 'job', jetzt });
      for (const g of r.geloescht) log(`Löschjob: Klasse ${g.klasse} gelöscht (${g.kinder} Kinder, ${g.ereignisse} Ereignisse).`);
      for (const a of r.abgelehnt) log(`Löschjob: Klasse ${a.klasse} NICHT gelöscht: ${a.grund}`);
      const datei = await erstelleSicherung(opt.repo.db, opt.backupDir, jetzt);
      const weg = raeumeSicherungenAuf(opt.backupDir, opt.backupTage, jetzt);
      log(`Sicherung angelegt: ${datei}; ${weg.length} alte Sicherung(en) entfernt.`);
    } catch (e) {
      log(`Tageslauf fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      laeuft = false;
    }
  };
  const pruefe = () => {
    const heute = new Date().toISOString().slice(0, 10);
    if (heute === letzterTag) return;
    letzterTag = heute;
    void tageslauf();
  };
  const erster = setTimeout(pruefe, 30_000);
  const takt = setInterval(pruefe, opt.prueftaktMs ?? 3600_000);
  erster.unref();
  takt.unref();
  return {
    stoppen() {
      clearTimeout(erster);
      clearInterval(takt);
    },
    tageslauf,
  };
}
