import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/** Führt `main` nur aus, wenn die Datei direkt gestartet wurde (nicht beim Import in Tests); Fehler ⇒ Meldung und Exit-Code 1. */
export function alsCli(metaUrl: string, main: () => Promise<number | void>): void {
  if (!process.argv[1] || resolve(process.argv[1]) !== fileURLToPath(metaUrl)) return;
  main().then(
    (code) => process.exit(code ?? 0),
    (e: unknown) => {
      console.error(`Fehler: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    },
  );
}

export function pflicht(wert: string | undefined, option: string): string {
  if (!wert) throw new Error(`--${option} ist Pflicht.`);
  return wert;
}
