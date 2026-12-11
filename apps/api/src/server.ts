import { buildApp } from './app';
import { ladeConfig } from './config';

const config = ladeConfig();
if (!process.env['LERNTYP_TOKEN_SECRET']) console.warn('Hinweis: LERNTYP_TOKEN_SECRET ist nicht gesetzt; flüchtiges Geheimnis, Tokens verfallen beim Neustart.');
const app = await buildApp({ config });
await app.listen({ port: config.port, host: config.host });
const beenden = () => void app.close().then(() => process.exit(0));
process.on('SIGTERM', beenden);
process.on('SIGINT', beenden);
