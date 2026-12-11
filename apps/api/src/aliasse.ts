import { randomInt } from 'node:crypto';

/** Erzeugt `anzahl` eindeutige Aliasse „Tier-NN“ aus der Wortliste (zufällig, ohne Wiederholung). */
export function erzeugeAliasse(tiere: readonly string[], anzahl: number): string[] {
  const moeglich = tiere.length * 99;
  if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > Math.min(moeglich, 200)) throw new Error(`Anzahl der Aliasse muss zwischen 1 und ${Math.min(moeglich, 200)} liegen`);
  const alle = new Set<string>();
  while (alle.size < anzahl) {
    alle.add(`${tiere[randomInt(tiere.length)]!}-${String(randomInt(1, 100)).padStart(2, '0')}`);
  }
  return [...alle];
}
