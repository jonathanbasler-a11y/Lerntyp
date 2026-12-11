import vorlesenDatenRoh from '@data/audio/vorlesen-daten.json';

/**
 * Audiodateien zu Texten aus den Parcours- und Profil-Daten (data/audio/vorlesen-daten.json).
 * Schlüssel: `<aufgabe>.hinweis1|hinweis2|fehler`, `<station>.muster`, `karte.<id>`, `fallback`,
 * `superkraft.<strategie>`, `tipp.<strategie>`, `sk_frage.<strategie>`. Fehlt ein Eintrag, bleibt der Text stumm.
 */
const datei = new Map<string, string>(vorlesenDatenRoh.map((v) => [v.key, v.datei]));

export const datenAudio = (...keys: readonly string[]): string[] => keys.flatMap((k) => datei.get(k) ?? []);

/**
 * Prüfen-Satz „Du hast {n} geschafft, du hattest {ziel} geplant.“ aus vorproduzierten Bausteinen
 * (`pruefen.ziel_anders.1|2|3`, `zahl.0` … `zahl.5`), in der Reihenfolge des Bildschirmtexts.
 */
export const pruefenSatzAudio = (geschafft: number, ziel: number): string[] =>
  datenAudio('pruefen.ziel_anders.1', `zahl.${geschafft}`, 'pruefen.ziel_anders.2', `zahl.${ziel}`, 'pruefen.ziel_anders.3');
