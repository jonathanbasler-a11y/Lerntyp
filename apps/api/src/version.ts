import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Version aus `apps/api/package.json` (für den Health-Check). */
export const VERSION: string = (() => {
  try {
    return (JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { version?: string }).version ?? 'unbekannt';
  } catch {
    return 'unbekannt';
  }
})();
