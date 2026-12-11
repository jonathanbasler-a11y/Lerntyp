import { buildApp } from './app';
import { ladeConfig } from './config';
import { oeffneDb } from './db';
import { starteTagesplaner } from './planer';
import { SqliteRepo } from './repo-sqlite';

const config = ladeConfig();
if (!process.env['LERNTYP_TOKEN_SECRET']) console.warn('Hinweis: LERNTYP_TOKEN_SECRET ist nicht gesetzt; flüchtiges Geheimnis, Tokens verfallen beim Neustart.');
const repo = new SqliteRepo(oeffneDb(config.dbPath));
const app = await buildApp({ config, repo });
const planer = config.planer
  ? starteTagesplaner({ repo, backupDir: config.backupDir, backupTage: config.backupTage, log: (z) => app.log.info(z) })
  : null;
app.addHook('onClose', async () => {
  planer?.stoppen();
  repo.schliessen();
});
await app.listen({ port: config.port, host: config.host });
const beenden = () => void app.close().then(() => process.exit(0));
process.on('SIGTERM', beenden);
process.on('SIGINT', beenden);
