import type { EventEnvelope, Rotation } from '@lerntyp/shared';

export type Art = 'haupt' | 'folge';

export interface KlasseRow {
  id: string;
  name_intern: string | null;
  zugangscode_hash: string;
  schuljahr: string | null;
  loeschdatum: string | null;
  erstellt_am: string;
}

export interface SitzungRow {
  id: string;
  klasse_id: string;
  code: string;
  art: Art;
  bezug_sitzung_id: string | null;
  freigabe: string;
  join_zaehler: number;
  erstellt_am: string;
}

export interface TeilnehmerRow {
  id: string;
  klasse_id: string;
  alias: string;
  rotation: Rotation | null;
  seed: number | null;
  consent_research: boolean;
  consent_gesetzt_am: string | null;
}

export type EreignisRow = EventEnvelope & { empfangen_am: string };

export interface AntwortRow {
  id: string;
  ereignis_id: string;
  sitzung_id: string;
  teilnehmer_alias: string;
  modul: string;
  item_id: string;
  bedingung: 'wort' | 'bild' | 'bild_wort' | null;
  test: 'sofort' | 'verzoegert' | null;
  korrekt: boolean | null;
  rt_ms: number;
  versuch: number;
}

export interface ExportLogRow {
  id: string;
  durch: string;
  zeitpunkt: string;
  klasse_id: string;
  klasse_bezeichnung: string | null;
  anzahl_kinder: number;
  anzahl_ereignisse: number;
  /** JSON-Text: Liste von `{ datei, sha256 }`. */
  dateien: string;
}

export type LoeschAusloeser = 'job' | 'cli' | 'lehrkraft';

export interface LoeschLogRow {
  id: string;
  zeitpunkt: string;
  art: 'klasse' | 'kind';
  klasse_id: string;
  klasse_bezeichnung: string | null;
  ausgeloest_durch: LoeschAusloeser;
  ohne_export: number;
  anzahl_kinder: number;
  anzahl_ereignisse: number;
}
