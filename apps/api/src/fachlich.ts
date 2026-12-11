import { randomUUID } from 'node:crypto';
import {
  BEDINGUNGEN,
  PHASEN_FOLGE,
  PHASEN_STUNDE,
  berechneKennwerte,
  berechneProfil,
  indikatoren,
  klassenErgebnis,
  naechsterSchritt,
  naechsterSchrittStunde,
  teilnahme,
  testSequenz,
  vergleichSofortVerzoegert,
  type Bedingung,
  type EventEnvelope,
  type PhaseFolge,
  type PhaseStunde,
  type Rotation,
  type Station,
  type TestAntwort,
  type TestZeitpunkt,
} from '@lerntyp/shared';
import type { Inhalte } from './daten';
import type { Repo } from './repo';
import type { AntwortRow, SitzungRow, TeilnehmerRow } from './types';

/** Erlaubte Freigabestufen je Art der Sitzung. */
export const phasenFuer = (art: SitzungRow['art']): readonly string[] => (art === 'haupt' ? PHASEN_STUNDE : PHASEN_FOLGE);

export interface Stand {
  stunde: SitzungRow['art'];
  sitzung: string;
  freigabe: string;
  simuliert: false;
  bezug_sitzung: string | null;
  phasen: readonly string[];
  /** Beitrittscode für den Beamer; nur in Antworten an die Lehrkraft. */
  code?: string;
}

export function standVon(s: SitzungRow, mitCode: boolean): Stand {
  return {
    stunde: s.art,
    sitzung: s.id,
    freigabe: s.freigabe,
    simuliert: false,
    bezug_sitzung: s.bezug_sitzung_id,
    phasen: phasenFuer(s.art),
    ...(mitCode ? { code: s.code } : {}),
  };
}

/** Sitzungen, deren Ereignisse zu einer Sitzung gehören: bei einer Folgestunde auch die Hauptstunde. */
export const sitzungsIds = (s: SitzungRow): string[] => (s.bezug_sitzung_id ? [s.bezug_sitzung_id, s.id] : [s.id]);

// ---------------------------------------------------------------------------
// Antwort-Sicht (03 §4.5), beim Ingest materialisiert.
// ---------------------------------------------------------------------------

export function antwortAusEreignis(
  e: EventEnvelope,
  teilnehmer: ReadonlyMap<string, TeilnehmerRow>,
  inhalte: Inhalte,
  cache: Map<string, ReturnType<typeof testSequenz>>,
): AntwortRow | null {
  if (e.typ !== 'antwort_abgegeben') return null;
  const p = e.payload;
  if (e.modul === 'parcours') {
    return {
      id: randomUUID(),
      ereignis_id: e.id,
      sitzung_id: e.sitzung,
      teilnehmer_alias: e.teilnehmer_alias,
      modul: e.modul,
      item_id: String(p['aufgabe_id']),
      bedingung: null,
      test: null,
      korrekt: p['korrekt'] === true,
      rt_ms: Number(p['rt_ms']),
      versuch: Number(p['versuch']),
    };
  }
  if (e.modul !== 'lerndetektive') return null;
  const test = p['test'] as TestZeitpunkt;
  const t = teilnehmer.get(e.teilnehmer_alias);
  let alt = p['alt'] === true;
  let bedingung: Bedingung | null = null;
  if (t?.rotation && t.seed !== null) {
    const key = `${e.teilnehmer_alias}/${test}`;
    let seq = cache.get(key);
    if (!seq) {
      seq = testSequenz(inhalte.lerndetektive, t.rotation, t.seed, test);
      cache.set(key, seq);
    }
    const eintrag = seq.find((x) => x.item_id === p['item_id']);
    if (eintrag) {
      alt = eintrag.alt;
      bedingung = eintrag.bedingung;
    }
  }
  return {
    id: randomUUID(),
    ereignis_id: e.id,
    sitzung_id: e.sitzung,
    teilnehmer_alias: e.teilnehmer_alias,
    modul: e.modul,
    item_id: String(p['item_id']),
    bedingung,
    test,
    korrekt: alt === (p['antwort'] === 'dabei'),
    rt_ms: Number(p['rt_ms']),
    versuch: 1,
  };
}

// ---------------------------------------------------------------------------
// Live-Fortschritt (nur Lehrkraft): Schritt-Art, Hilfe, Pause, Ton – nie Ergebnisse.
// ---------------------------------------------------------------------------

export interface LiveZeile {
  alias: string;
  schritt: string;
  station?: Station;
  hilfe: boolean;
  pausiert: boolean;
  ton_problem: boolean;
  letzte_aktivitaet: string | null;
}

export async function liveZeile(
  repo: Repo,
  inhalte: Inhalte,
  sitzung: SitzungRow,
  t: TeilnehmerRow,
  letzteAktivitaet: string | null,
): Promise<LiveZeile> {
  const evs = await repo.ereignisse({ sitzungIds: sitzungsIds(sitzung), alias: t.alias });
  const eigene = evs.filter((e) => e.sitzung === sitzung.id);
  const letzteTyp = eigene.length ? eigene.reduce((a, b) => (b.client_seq >= a.client_seq ? b : a)) : null;
  const pausen = eigene.filter((e) => e.typ === 'pause').sort((a, b) => a.zeitstempel.localeCompare(b.zeitstempel) || a.client_seq - b.client_seq);
  const zeile: LiveZeile = {
    alias: t.alias,
    schritt: 'unbekannt',
    hilfe: letzteTyp?.typ === 'hilfe_angefordert',
    pausiert: pausen[pausen.length - 1]?.payload['aktiv'] === true,
    ton_problem: evs.some((e) => e.typ === 'audio_check') && !teilnahme(evs, inhalte.lerndetektive).audio_ok,
    letzte_aktivitaet: letzteAktivitaet,
  };
  if (!t.rotation || t.seed === null) return zeile;
  try {
    const basis = { sitzung: sitzung.id, daten: inhalte.lerndetektive, rotation: t.rotation as Rotation, seed: t.seed, ereignisse: evs };
    if (sitzung.art === 'haupt') {
      const s = naechsterSchrittStunde({ ...basis, freigabe: sitzung.freigabe as PhaseStunde, parcours: inhalte.parcours });
      zeile.schritt = s.art;
      if (s.art === 'parcours') zeile.station = s.station;
    } else {
      zeile.schritt = naechsterSchritt({ ...basis, stunde: 'folge', freigabe: sitzung.freigabe as PhaseFolge }).art;
    }
  } catch {
    // Unlesbare Ereignisse dürfen das Cockpit nicht lahmlegen.
  }
  return zeile;
}

export async function liveZeilen(repo: Repo, inhalte: Inhalte, sitzung: SitzungRow): Promise<LiveZeile[]> {
  const [aliasse, alle, aktiv] = await Promise.all([repo.beigetreteneAliasse(sitzung.id), repo.teilnehmerDerKlasse(sitzung.klasse_id), repo.letzteAktivitaet(sitzung.id)]);
  const nachAlias = new Map(alle.map((t) => [t.alias, t]));
  const zeilen: LiveZeile[] = [];
  for (const alias of aliasse) {
    const t = nachAlias.get(alias);
    if (t) zeilen.push(await liveZeile(repo, inhalte, sitzung, t, aktiv.get(alias) ?? null));
  }
  return zeilen;
}

// ---------------------------------------------------------------------------
// Klassenergebnis (02 §7, 01 §7.5): Aggregat mit Mindestgruppe, serverseitig erzwungen.
// ---------------------------------------------------------------------------

type JeBedingung = Record<Bedingung, number | null>;

function korrigiert(inhalte: Inhalte, t: TeilnehmerRow, antworten: readonly TestAntwort[], test: TestZeitpunkt): JeBedingung | null {
  if (!t.rotation || t.seed === null) return null;
  const kw = berechneKennwerte(testSequenz(inhalte.lerndetektive, t.rotation, t.seed, test), antworten, test);
  if (kw.beantwortet === 0) return null;
  return Object.fromEntries(BEDINGUNGEN.map((b) => [b, kw.bedingungen[b].korrigiert])) as JeBedingung;
}

export async function klassenAuswertung(repo: Repo, inhalte: Inhalte, sitzung: SitzungRow) {
  const mindestgruppe = inhalte.lerndetektive.ablauf.mindestgruppe;
  const ids = sitzungsIds(sitzung);
  const sichtbar = sitzung.art === 'haupt' ? PHASEN_STUNDE.indexOf(sitzung.freigabe as PhaseStunde) >= PHASEN_STUNDE.indexOf('ergebnis') : PHASEN_FOLGE.indexOf(sitzung.freigabe as PhaseFolge) >= PHASEN_FOLGE.indexOf('vergleich');
  const basis = { sitzung: sitzung.id, art: sitzung.art, mindestgruppe, sichtbar };
  if (!sichtbar) return { ...basis, n_kinder: 0, ergebnis: null, vergleich: null, grund: 'noch_nicht_freigegeben' as const };

  const teilnehmer = new Map((await repo.teilnehmerDerKlasse(sitzung.klasse_id)).map((t) => [t.alias, t]));
  const aliasse = new Set<string>();
  for (const id of ids) for (const a of await repo.beigetreteneAliasse(id)) aliasse.add(a);
  const alle = await repo.ereignisse({ sitzungIds: ids });
  const kinder = [];
  for (const alias of aliasse) {
    const t = teilnehmer.get(alias);
    if (!t) continue;
    const evs = alle.filter((e) => e.teilnehmer_alias === alias && e.modul === 'lerndetektive');
    const antworten = evs.filter((e) => e.typ === 'antwort_abgegeben').map((e) => e.payload as TestAntwort);
    const v4 = evs.find((e) => e.typ === 'vorliebe_beantwortet' && e.payload['item_id'] === 'V4');
    const sofort = korrigiert(inhalte, t, antworten, 'sofort');
    if (!sofort) continue;
    kinder.push({ vermutung: v4 ? (v4.payload['antwort'] as Bedingung) : null, sofort, verzoegert: korrigiert(inhalte, t, antworten, 'verzoegert') });
  }
  // Unter der Mindestgröße gibt es auch für „Alle“ keine Werte: bei kleinen Klassen ließen sich Einzelwerte ablesen.
  if (kinder.length < mindestgruppe) return { ...basis, n_kinder: kinder.length, ergebnis: null, vergleich: null, grund: 'zu_wenige_kinder' as const };
  return {
    ...basis,
    n_kinder: kinder.length,
    ergebnis: klassenErgebnis(
      kinder.map((k) => ({ vermutung: k.vermutung, korrigiert: k.sofort })),
      mindestgruppe,
    ),
    vergleich:
      sitzung.art === 'folge'
        ? vergleichSofortVerzoegert(
            kinder.map((k) => ({ sofort: k.sofort, verzoegert: k.verzoegert })),
            mindestgruppe,
          )
        : null,
    grund: null,
  };
}

// ---------------------------------------------------------------------------
// Einzelprofil (01 §7.5): Karten, Superkraft, Indikatoren in Worten – nie Lerndetektive-Ergebnisse.
// ---------------------------------------------------------------------------

export async function einzelprofil(repo: Repo, inhalte: Inhalte, klasseId: string, alias: string) {
  const sitzungen = await repo.sitzungenDerKlasse(klasseId);
  const evs = await repo.ereignisse({ sitzungIds: sitzungen.map((s) => s.id), alias });
  const p = berechneProfil(evs, inhalte.karten);
  const { _begruendungen, _arten, ...verhalten } = indikatoren(evs);
  void _begruendungen;
  void _arten;
  return {
    alias,
    profil: { regelversion: p.regelversion, karten_ids: p.karten_ids, superkraft: p.superkraft, fallback: p.fallback },
    indikatoren: verhalten,
  };
}
