import symbole from '@data/aliasse/symbole.json';

const SYMBOLE: Readonly<Record<string, string>> = symbole.symbole;

/** Tiersymbol zu einem Alias „Tier-NN“; unbekannte Tiere bekommen eine Pfote. */
export function symbolFuer(alias: string): string {
  return SYMBOLE[alias.split('-')[0] ?? ''] ?? '🐾';
}
