import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BEDINGUNGEN,
  berechneKennwerte,
  teilnahme,
  testSequenz,
  vorliebeGruppe,
  type Bedingung,
  type EventEnvelope,
  type TestAntwort,
  type TestZeitpunkt,
} from '@lerntyp/shared';
import type { Inhalte } from './daten';
import type { Repo } from './repo';
import type { KlasseRow, LoeschAusloeser } from './types';

/** Datenlebenszyklus (03 §10, 04 §7): Löschung und Forschungsexport. Reine Logik über die Repository-Schicht. */

const tagVon = (jetzt: Date): string => jetzt.toISOString().slice(0, 10);

/** Klasse per interner Bezeichnung (`4a`) oder ID; mehrdeutig oder unbekannt ⇒ Fehler. */
export async function findeKlasse(repo: Repo, bezeichnung: string): Promise<KlasseRow> {
  const alle = await repo.klassen();
  const treffer = alle.filter((k) => k.name_intern === bezeichnung || k.id === bezeichnung);
  if (treffer.length === 0) throw new Error(`Klasse „${bezeichnung}“ nicht gefunden.`);
  if (treffer.length > 1) throw new Error(`Klasse „${bezeichnung}“ ist mehrdeutig (${treffer.length} Treffer); bitte die Klassen-ID angeben.`);
  return treffer[0]!;
}

/** Offen = einwilligende Kinder haben Daten (oder eine später gesetzte Einwilligung), die noch in keinem Export stehen. */
export async function exportOffen(repo: Repo, klasseId: string): Promise<boolean> {
  const stand = await repo.forschungsStand(klasseId);
  if (!stand) return false;
  const letzter = await repo.letzterExport(klasseId);
  return !letzter || letzter < stand;
}

export interface LoeschErgebnis {
  klasse: string;
  kinder: number;
  ereignisse: number;
  /** `true`, wenn die Sperre „Export vor Löschung“ übergangen wurde (steht im Löschprotokoll). */
  ohneExport: boolean;
}

export class ExportFehltFehler extends Error {
  constructor(klasse: string) {
    super(`Klasse „${klasse}“ hat einwilligende Kinder, deren Daten noch nicht exportiert sind (kein Export nach dem letzten Ereignis). Erst \`npm run export:forschung\` ausführen oder bewusst mit --ohne-export löschen.`);
  }
}

/** Löscht eine Klasse vollständig; verweigert bei fehlendem Export, außer `ohneExport`. */
export async function loescheKlasse(repo: Repo, klasse: KlasseRow, opt: { ohneExport: boolean; ausgeloestDurch: LoeschAusloeser; jetzt?: Date }): Promise<LoeschErgebnis> {
  const name = klasse.name_intern ?? klasse.id;
  const offen = await exportOffen(repo, klasse.id);
  if (offen && !opt.ohneExport) throw new ExportFehltFehler(name);
  const r = await repo.loescheKlasse(klasse.id, { jetzt: (opt.jetzt ?? new Date()).toISOString(), ausgeloestDurch: opt.ausgeloestDurch, ohneExport: offen });
  if (!r) throw new Error(`Klasse „${name}“ existiert nicht mehr.`);
  return { klasse: name, ...r, ohneExport: offen };
}

export interface JobErgebnis {
  geloescht: LoeschErgebnis[];
  abgelehnt: { klasse: string; grund: string }[];
}

/** Löscht alle Klassen mit `loeschdatum <= heute`. Klassen mit offenem Export bleiben stehen (außer `ohneExport`). */
export async function loescheFaellige(repo: Repo, opt: { ohneExport: boolean; ausgeloestDurch: LoeschAusloeser; jetzt?: Date }): Promise<JobErgebnis> {
  const jetzt = opt.jetzt ?? new Date();
  const ergebnis: JobErgebnis = { geloescht: [], abgelehnt: [] };
  for (const klasse of await repo.faelligeKlassen(tagVon(jetzt))) {
    try {
      ergebnis.geloescht.push(await loescheKlasse(repo, klasse, { ...opt, jetzt }));
    } catch (e) {
      ergebnis.abgelehnt.push({ klasse: klasse.name_intern ?? klasse.id, grund: e instanceof Error ? e.message : String(e) });
    }
  }
  return ergebnis;
}

// ---------------------------------------------------------------------------
// Forschungsexport
// ---------------------------------------------------------------------------

const csvZelle = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'string' ? v : String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const csv = (kopf: readonly string[], zeilen: readonly (readonly unknown[])[]): string => [kopf, ...zeilen].map((z) => z.map(csvZelle).join(',')).join('\n') + '\n';

/** Verschachtelte Payloads → flache Spalten (`a.b`); Listen werden mit `|` verbunden. */
export function flach(wert: unknown, praefix = '', aus: Record<string, string | number | boolean | null> = {}): Record<string, string | number | boolean | null> {
  if (Array.isArray(wert)) aus[praefix] = wert.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join('|');
  else if (wert !== null && typeof wert === 'object') for (const [k, v] of Object.entries(wert)) flach(v, praefix ? `${praefix}.${k}` : k, aus);
  else aus[praefix] = wert as string | number | boolean | null;
  return aus;
}

const sha256 = (inhalt: string): string => createHash('sha256').update(inhalt).digest('hex');

export const EXPORT_DATEIEN = { ereignisse: 'forschung_ereignisse.csv', kinder: 'forschung_kinder.csv' } as const;

export interface ExportErgebnis {
  zielDir: string;
  forschungsIds: number;
  anzahlKinder: number;
  anzahlEreignisse: number;
  dateien: { datei: string; sha256: string }[];
}

export class KeineEinwilligungFehler extends Error {
  constructor(klasse: string) {
    super(`Klasse „${klasse}“ hat kein Kind mit Einwilligung (consent_research = true); es wurde nichts exportiert.`);
  }
}

/**
 * Forschungsexport (03 §10): nur einwilligende Kinder, Alias → zufällige Forschungs-ID (je Export neu, Zuordnung wird nicht gespeichert),
 * keine Direktidentifikatoren, Zeiten relativ zum Sitzungsbeginn. Schreibt zwei CSV-Dateien und ein Export-Protokoll.
 */
export async function exportiereForschung(repo: Repo, inhalte: Inhalte, p: { klasse: KlasseRow; zielDir: string; durch: string; jetzt?: Date }): Promise<ExportErgebnis> {
  const name = p.klasse.name_intern ?? p.klasse.id;
  if (!p.durch.trim()) throw new Error('--durch (Name der ausführenden Person) ist Pflicht.');
  const { kinder, sitzungen, ereignisse } = await repo.forschungsDaten(p.klasse.id);
  if (kinder.length === 0) throw new KeineEinwilligungFehler(name);
  for (const datei of Object.values(EXPORT_DATEIEN)) {
    if (existsSync(join(p.zielDir, datei))) throw new Error(`${join(p.zielDir, datei)} existiert bereits; bitte ein leeres Zielverzeichnis wählen.`);
  }

  // Zufällige IDs; die Zuordnung lebt nur in diesem Funktionsaufruf und wird nie geschrieben.
  const ids = new Map<string, string>(kinder.map((k) => [k.alias, randomUUID()]));
  const sitzungNr = new Map(sitzungen.map((s, i) => [s.id, { art: s.art, nr: i + 1, start: Date.parse(s.erstellt_am) }]));
  const reihenfolge = [...ids.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const zeilen: { id: string; art: string; nr: number; modul: string; typ: string; rel: number; payload: Record<string, string | number | boolean | null> }[] = [];
  const nachAlias = new Map<string, EventEnvelope[]>();
  for (const e of ereignisse) {
    const s = sitzungNr.get(e.sitzung);
    const id = ids.get(e.teilnehmer_alias);
    if (!s || !id) continue;
    zeilen.push({ id, art: s.art, nr: s.nr, modul: e.modul, typ: e.typ, rel: Date.parse(e.zeitstempel) - s.start, payload: flach(e.payload) });
    // Der Seed bliebe über Exporte hinweg gleich und würde die je Export neue Forschungs-ID aushebeln.
    delete zeilen[zeilen.length - 1]!.payload['seed'];
    const l = nachAlias.get(e.teilnehmer_alias) ?? [];
    l.push(e);
    nachAlias.set(e.teilnehmer_alias, l);
  }
  const rang = new Map(reihenfolge.map(([, id], i) => [id, i]));
  // Stabil: nach Forschungs-ID (zufällige Reihenfolge, nicht alphabetisch nach Alias), innerhalb eines Kindes chronologisch (Eingangsreihenfolge).
  const sortiert = zeilen.map((z, i) => ({ z, i })).sort((a, b) => rang.get(a.z.id)! - rang.get(b.z.id)! || a.i - b.i).map((x) => x.z);

  const payloadSpalten = [...new Set(sortiert.flatMap((z) => Object.keys(z.payload)))].sort();
  const ereignisCsv = csv(
    ['forschungs_id', 'sitzung_art', 'sitzung_nr', 'modul', 'typ', 'relative_ms', ...payloadSpalten.map((s) => `payload.${s}`)],
    sortiert.map((z) => [z.id, z.art, z.nr, z.modul, z.typ, z.rel, ...payloadSpalten.map((s) => z.payload[s])]),
  );

  const kennwertSpalten = (t: TestZeitpunkt) => [
    `${t}_beantwortet`,
    `${t}_vollstaendig`,
    `${t}_fehlalarmquote`,
    ...BEDINGUNGEN.flatMap((b) => [`${t}_${b}_trefferquote`, `${t}_${b}_korrigiert`, `${t}_${b}_d_prime`]),
  ];
  const kennwerte = (rotation: NonNullable<(typeof kinder)[number]['rotation']>, seed: number, antworten: TestAntwort[], t: TestZeitpunkt): unknown[] => {
    const kw = berechneKennwerte(testSequenz(inhalte.lerndetektive, rotation, seed, t), antworten, t);
    return [kw.beantwortet, kw.vollstaendig, kw.fehlalarm.quote, ...BEDINGUNGEN.flatMap((b) => [kw.bedingungen[b].trefferquote, kw.bedingungen[b].korrigiert, kw.bedingungen[b].d_prime])];
  };
  const leer = (n: number) => Array.from({ length: n }, () => null);
  const kinderZeilen = reihenfolge.map(([alias, id]) => {
    const k = kinder.find((x) => x.alias === alias)!;
    const evs = nachAlias.get(alias) ?? [];
    const ld = evs.filter((e) => e.modul === 'lerndetektive');
    const antworten = ld.filter((e) => e.typ === 'antwort_abgegeben').map((e) => e.payload as TestAntwort);
    const vorlieben = new Map<string, Bedingung>();
    for (const e of ld) if (e.typ === 'vorliebe_beantwortet' && !vorlieben.has(String(e.payload['item_id']))) vorlieben.set(String(e.payload['item_id']), e.payload['antwort'] as Bedingung);
    const tn = teilnahme(evs, inhalte.lerndetektive);
    const kann = k.rotation !== null && k.seed !== null;
    return [
      id,
      k.rotation,
      vorliebeGruppe(vorlieben),
      vorlieben.get('V4') ?? null,
      tn.audio_ok,
      tn.hat_gelernt,
      tn.lernen_abgebrochen,
      ...(kann ? kennwerte(k.rotation!, k.seed!, antworten, 'sofort') : leer(kennwertSpalten('sofort').length)),
      ...(kann ? kennwerte(k.rotation!, k.seed!, antworten, 'verzoegert') : leer(kennwertSpalten('verzoegert').length)),
    ];
  });
  const kinderCsv = csv(['forschungs_id', 'rotation', 'vorliebe_gruppe', 'vermutung_v4', 'audio_ok', 'hat_gelernt', 'lernen_abgebrochen', ...kennwertSpalten('sofort'), ...kennwertSpalten('verzoegert')], kinderZeilen);

  const dateien = [
    { datei: EXPORT_DATEIEN.ereignisse, inhalt: ereignisCsv },
    { datei: EXPORT_DATEIEN.kinder, inhalt: kinderCsv },
  ];
  mkdirSync(p.zielDir, { recursive: true });
  const geschrieben: string[] = [];
  try {
    for (const d of dateien) {
      writeFileSync(join(p.zielDir, d.datei), d.inhalt, { flag: 'wx', mode: 0o600 });
      geschrieben.push(join(p.zielDir, d.datei));
    }
    await repo.schreibeExportLog({
      durch: p.durch.trim(),
      zeitpunkt: (p.jetzt ?? new Date()).toISOString(),
      klasse_id: p.klasse.id,
      klasse_bezeichnung: p.klasse.name_intern,
      anzahl_kinder: kinder.length,
      anzahl_ereignisse: sortiert.length,
      dateien: JSON.stringify(dateien.map((d) => ({ datei: d.datei, sha256: sha256(d.inhalt) }))),
    });
  } catch (e) {
    for (const f of geschrieben) rmSync(f, { force: true });
    throw e;
  }
  return { zielDir: p.zielDir, forschungsIds: ids.size, anzahlKinder: kinder.length, anzahlEreignisse: sortiert.length, dateien: dateien.map((d) => ({ datei: d.datei, sha256: sha256(d.inhalt) })) };
}
