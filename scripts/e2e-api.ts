/**
 * Startet die API für die Live-E2E-Tests: frische Wegwerf-Datenbank, eine Klasse mit 12 Aliassen.
 * Zugangscode und Aliasse stehen danach in `<tmp>/lerntyp-e2e-live/klasse.json` (nur für Tests).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../apps/api/src/app';
import { legeKlasseAn } from '../apps/api/src/cli/klasse-anlegen';
import { ladeConfig } from '../apps/api/src/config';
import { ladeInhalte } from '../apps/api/src/daten';
import { oeffneDb } from '../apps/api/src/db';
import { SqliteRepo } from '../apps/api/src/repo-sqlite';

export const E2E_ORDNER = join(tmpdir(), 'lerntyp-e2e-live');
const port = Number(process.env['E2E_API_PORT'] ?? 3100);

rmSync(E2E_ORDNER, { recursive: true, force: true });
mkdirSync(E2E_ORDNER, { recursive: true });
const config = ladeConfig({
  ...process.env,
  LERNTYP_DB_PATH: join(E2E_ORDNER, 'e2e.sqlite'),
  LERNTYP_TOKEN_SECRET: 'e2e-geheimnis-e2e-geheimnis-e2e-geheimnis',
  LERNTYP_RATE_GLOBAL: '100000',
  LERNTYP_RATE_ANMELDUNG: '100000',
  LERNTYP_RATE_BEITRITT: '100000',
  LERNTYP_RATE_EREIGNISSE: '100000',
  PORT: String(port),
  HOST: '127.0.0.1',
});
const repo = new SqliteRepo(oeffneDb(config.dbPath));
const klasse = await legeKlasseAn(repo, { name: 'e2e', aliasse: 12, tiere: ladeInhalte(config.dataDir).tiere });
writeFileSync(join(E2E_ORDNER, 'klasse.json'), JSON.stringify({ zugangscode: klasse.zugangscode, aliasse: klasse.aliasse, api: `http://127.0.0.1:${port}` }));
const app = await buildApp({ config, repo });
await app.listen({ port: config.port, host: config.host });
console.log(`E2E-API läuft auf Port ${port}`);
const beenden = () => void app.close().then(() => process.exit(0));
process.on('SIGTERM', beenden);
process.on('SIGINT', beenden);
