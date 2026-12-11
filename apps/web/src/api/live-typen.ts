import type { Indikatoren, KlassenErgebnis, Strategie, vergleichSofortVerzoegert } from '@lerntyp/shared';

/** Antworttypen der API (apps/api/README.md). Nur Verhalten und Aggregate, nie Namen. */

export type SitzungArt = 'haupt' | 'folge';

export interface SitzungInfo {
  id: string;
  stunde: SitzungArt;
  sitzung: string;
  freigabe: string;
  phasen: string[];
  bezug_sitzung: string | null;
  code: string;
  erstellt_am: string;
}

export interface LiveZeile {
  alias: string;
  schritt: string;
  station?: string;
  hilfe: boolean;
  pausiert: boolean;
  ton_problem: boolean;
  letzte_aktivitaet: string | null;
}

export interface CockpitLiveAntwort {
  hinweis: string;
  anzahl_klasse: number;
  beigetreten: number;
  teilnehmer: LiveZeile[];
}

export interface KlassenergebnisAntwort {
  hinweis: string;
  sitzung: string;
  art: SitzungArt;
  mindestgruppe: number;
  sichtbar: boolean;
  n_kinder: number;
  ergebnis: KlassenErgebnis | null;
  vergleich: NonNullable<ReturnType<typeof vergleichSofortVerzoegert>> | null;
  grund: null | 'noch_nicht_freigegeben' | 'zu_wenige_kinder';
}

export interface ProfilAntwort {
  hinweis: string;
  alias: string;
  profil: { regelversion: string | number; karten_ids: string[]; superkraft: Strategie; fallback: boolean };
  indikatoren: Omit<Indikatoren, '_begruendungen' | '_arten'>;
}

export interface TeilnehmerEinwilligung {
  alias: string;
  consent_research: boolean;
}

export interface TeilnehmerListe {
  hinweis: string;
  teilnehmer: TeilnehmerEinwilligung[];
}

export class ApiFehler extends Error {
  constructor(
    readonly status: number,
    readonly fehler: string,
    meldung: string,
  ) {
    super(meldung);
  }
}
