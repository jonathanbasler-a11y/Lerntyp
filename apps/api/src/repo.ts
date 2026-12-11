import type { EventEnvelope } from '@lerntyp/shared';
import type { AntwortRow, Art, EreignisRow, ExportLogRow, KlasseRow, LoeschAusloeser, SitzungRow, TeilnehmerRow } from './types';

/**
 * Repository-Schicht (03 §3.2): alle Datenbankzugriffe der API laufen hierüber.
 * Die Schnittstelle ist asynchron, damit eine Postgres-Implementierung sie ohne Änderung der Routen erfüllen kann.
 */
export interface Repo {
  klasseAnlegen(klasse: { id: string; nameIntern: string | null; zugangscodeHash: string; schuljahr: string | null; loeschdatum: string | null }, aliasse: readonly string[]): Promise<void>;
  klasse(id: string): Promise<KlasseRow | null>;

  /** Der Beitrittszähler startet bei der Zahl der Kinder der Klasse mit bereits vergebener Rotation (Folgestunden bleiben ausbalanciert). */
  sitzungAnlegen(p: { id: string; code: string; jetzt: string; klasseId: string; art: Art; bezugSitzungId: string | null; freigabe: string }): Promise<SitzungRow>;
  sitzung(id: string): Promise<SitzungRow | null>;
  sitzungNachCode(code: string): Promise<SitzungRow | null>;
  sitzungenDerKlasse(klasseId: string): Promise<SitzungRow[]>;
  setzeFreigabe(sitzungId: string, freigabe: string): Promise<void>;

  teilnehmerDerKlasse(klasseId: string): Promise<TeilnehmerRow[]>;
  teilnehmer(klasseId: string, alias: string): Promise<TeilnehmerRow | null>;
  setzeEinwilligung(klasseId: string, alias: string, wert: boolean, jetzt: string): Promise<boolean>;

  /**
   * Beitritt in einer Transaktion: vergibt beim ersten Beitritt Rotation (über `rotationFuer(zaehler)`) und Seed,
   * zählt den Beitrittszähler der Sitzung hoch und merkt den Beitritt. Wiederholter Beitritt ändert nichts.
   */
  beitreten(p: { sitzungId: string; klasseId: string; alias: string; rotationFuer: (zaehler: number) => string; neuerSeed: () => number; jetzt: string }): Promise<TeilnehmerRow | null>;
  beigetreteneAliasse(sitzungId: string): Promise<string[]>;

  /** Speichert idempotent; Rückgabe: IDs der neu gespeicherten bzw. schon vorhandenen Ereignisse. */
  speichereEreignisse(items: readonly { ereignis: EventEnvelope; antwort: AntwortRow | null }[], empfangenAm: string): Promise<{ neu: string[]; vorhanden: string[] }>;
  ereignisse(q: { sitzungIds: readonly string[]; alias?: string }): Promise<EreignisRow[]>;
  seqs(sitzungId: string, alias: string): Promise<number[]>;
  letzteAktivitaet(sitzungId: string): Promise<Map<string, string>>;

  // ---- Betrieb und Datenlebenszyklus (03 §10, 04 §7) ----------------------

  /** Wirft, wenn die Datenbank nicht antwortet (Health-Check). */
  ping(): Promise<void>;
  klassen(): Promise<KlasseRow[]>;
  /** Klassen mit `loeschdatum <= heute` (JJJJ-MM-TT). */
  faelligeKlassen(heute: string): Promise<KlasseRow[]>;

  /** Einwilligende Kinder, alle Sitzungen der Klasse (nach Erstellung) und nur die Ereignisse der einwilligenden Kinder. */
  forschungsDaten(klasseId: string): Promise<{ kinder: TeilnehmerRow[]; sitzungen: SitzungRow[]; ereignisse: EreignisRow[] }>;
  /** Jüngster Stand der Daten einwilligender Kinder (Ereignis oder Einwilligung), `null` ohne Ereignisse. */
  forschungsStand(klasseId: string): Promise<string | null>;
  letzterExport(klasseId: string): Promise<string | null>;
  schreibeExportLog(eintrag: Omit<ExportLogRow, 'id'>): Promise<void>;

  /** Entfernt Klasse samt Sitzungen, Teilnehmern, Beitritten, Ereignissen und Antworten in einer Transaktion und protokolliert (ohne Alias). */
  loescheKlasse(klasseId: string, p: { jetzt: string; ausgeloestDurch: LoeschAusloeser; ohneExport: boolean }): Promise<{ kinder: number; ereignisse: number } | null>;
  /** Entfernt ein Kind (Teilnehmer, Beitritte, Ereignisse, Antworten) in einer Transaktion; `null`, wenn der Alias fehlt. */
  loescheKind(klasseId: string, alias: string, p: { jetzt: string; ausgeloestDurch: LoeschAusloeser }): Promise<{ ereignisse: number } | null>;

  schliessen(): void;
}
