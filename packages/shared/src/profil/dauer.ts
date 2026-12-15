import type { EventEnvelope } from '../events';

/** Teile der Stunde, für die die Dauer ausgewiesen wird (Eltern-Ansicht, nur Demo). */
export const DAUER_TEILE = ['lerndetektive', 's1', 's2', 's3', 'profil', 'folgestunde'] as const;
export type DauerTeil = (typeof DAUER_TEILE)[number];

export interface DauerZeile {
  teil: DauerTeil;
  /** Ganze Minuten; 0 bedeutet „unter 1 Minute“. */
  minuten: number;
}

/**
 * Dauer je Teil aus den Ereigniszeitstempeln eines Kindes: erster bis letzter Zeitstempel des Teils.
 * Die früheste Sitzung gilt als Hauptstunde, jede spätere als Folgestunde. Teile ohne Ereignisse entfallen.
 * Unter 60 Sekunden ergibt 0, sonst wird auf ganze Minuten gerundet. Nur Zeitangaben, keine Bewertung.
 */
export function dauerJeTeil(ereignisse: readonly EventEnvelope[]): DauerZeile[] {
  const zeit = (e: EventEnvelope) => Date.parse(e.zeitstempel);
  const gueltig = ereignisse.filter((e) => e.modul !== 'start' && Number.isFinite(zeit(e)));
  if (gueltig.length === 0) return [];

  const frueheste = new Map<string, number>();
  for (const e of gueltig) frueheste.set(e.sitzung, Math.min(frueheste.get(e.sitzung) ?? Infinity, zeit(e)));
  const haupt = [...frueheste.entries()].sort((a, b) => a[1] - b[1])[0]![0];

  const teilVon = (e: EventEnvelope): DauerTeil | null => {
    if (e.sitzung !== haupt) return 'folgestunde';
    if (e.modul === 'lerndetektive') return 'lerndetektive';
    if (e.modul === 'profil') return 'profil';
    if (e.modul === 'parcours') {
      const s = e.payload['station'];
      return s === 's1' || s === 's2' || s === 's3' ? s : null;
    }
    return null;
  };

  const spanne = new Map<DauerTeil, [number, number]>();
  for (const e of gueltig) {
    const teil = teilVon(e);
    if (!teil) continue;
    const t = zeit(e);
    const alt = spanne.get(teil);
    spanne.set(teil, alt ? [Math.min(alt[0], t), Math.max(alt[1], t)] : [t, t]);
  }

  return DAUER_TEILE.flatMap((teil) => {
    const s = spanne.get(teil);
    if (!s) return [];
    const ms = s[1] - s[0];
    return [{ teil, minuten: ms < 60_000 ? 0 : Math.round(ms / 60_000) }];
  });
}
