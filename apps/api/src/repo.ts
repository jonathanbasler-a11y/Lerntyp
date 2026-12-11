import type { EventEnvelope } from '@lerntyp/shared';
import type { AntwortRow, Art, EreignisRow, KlasseRow, SitzungRow, TeilnehmerRow } from './types';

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

  schliessen(): void;
}
