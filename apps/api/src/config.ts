import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export interface RateLimits {
  /** Alle Routen, pro IP und Minute. */
  global: number;
  /** Lehrkraft-Anmeldung (Raten von Codes verhindern), pro IP und Minute. */
  anmeldung: number;
  /** Beitritt, pro IP + Alias und Minute (Schul-NAT: viele Geräte hinter einer IP). */
  beitritt: number;
  /** Ereignis-Upload, pro Token und Minute. */
  ereignisse: number;
}

export interface Config {
  port: number;
  host: string;
  /** Pfad zur SQLite-Datei oder `:memory:`. */
  dbPath: string;
  /** HMAC-Geheimnis für Tokens. */
  tokenSecret: string;
  /** Erlaubte Origin für CORS; `null` = kein CORS (gleiche Origin). */
  corsOrigin: string | null;
  /** Verzeichnis mit den Inhalten (JSON). */
  dataDir: string;
  trustProxy: boolean;
  lehrkraftTokenSekunden: number;
  kindTokenSekunden: number;
  rateLimit: RateLimits;
  /** Wird in Produktion verlangt; verhindert, dass ein flüchtiges Geheimnis unbemerkt genutzt wird. */
  produktion: boolean;
}

const zahl = (v: string | undefined, standard: number): number => {
  if (v === undefined || v === '') return standard;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Ungültiger Zahlenwert in der Umgebung: „${v}“`);
  return n;
};

/** Liest die Konfiguration aus Umgebungsvariablen (`LERNTYP_*`, `PORT`, `HOST`). */
export function ladeConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const produktion = env['NODE_ENV'] === 'production';
  let tokenSecret = env['LERNTYP_TOKEN_SECRET'];
  if (!tokenSecret) {
    if (produktion) throw new Error('LERNTYP_TOKEN_SECRET muss in Produktion gesetzt sein (mindestens 32 Zeichen).');
    // Nur Entwicklung: flüchtiges Geheimnis, Tokens gelten bis zum Neustart.
    tokenSecret = randomBytes(32).toString('hex');
  }
  if (produktion && tokenSecret.length < 32) throw new Error('LERNTYP_TOKEN_SECRET ist zu kurz (mindestens 32 Zeichen).');
  return {
    port: zahl(env['PORT'], 3000),
    host: env['HOST'] ?? '0.0.0.0',
    dbPath: env['LERNTYP_DB_PATH'] ?? './data/lerntyp.sqlite',
    tokenSecret,
    corsOrigin: env['LERNTYP_CORS_ORIGIN'] || null,
    dataDir: env['LERNTYP_DATA_DIR'] ?? fileURLToPath(new URL('../../../data', import.meta.url)),
    trustProxy: env['LERNTYP_TRUST_PROXY'] === '1',
    lehrkraftTokenSekunden: zahl(env['LERNTYP_LEHRKRAFT_TOKEN_SEKUNDEN'], 8 * 3600),
    kindTokenSekunden: zahl(env['LERNTYP_KIND_TOKEN_SEKUNDEN'], 12 * 3600),
    rateLimit: {
      global: zahl(env['LERNTYP_RATE_GLOBAL'], 600),
      anmeldung: zahl(env['LERNTYP_RATE_ANMELDUNG'], 10),
      beitritt: zahl(env['LERNTYP_RATE_BEITRITT'], 30),
      ereignisse: zahl(env['LERNTYP_RATE_EREIGNISSE'], 300),
    },
    produktion,
  };
}
