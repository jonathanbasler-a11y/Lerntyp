import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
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
  /** Standard-Löschdatum neuer Klassen (JJJJ-MM-TT, Schuljahresende; Datum zu verifizieren (R0)); `null` = keines. */
  schuljahresende: string | null;
  /** Verzeichnis der Datenbank-Sicherungen. */
  backupDir: string;
  /** Aufbewahrung der Sicherungen in Tagen. */
  backupTage: number;
  /** Täglicher Löschjob und tägliche Sicherung im API-Prozess (`server.ts`); Tests starten den Planer nie. */
  planer: boolean;
  /** Fastify-Log-Level (`silent` schaltet Logs aus). Logs enthalten nie IP-Adressen. */
  logLevel: string;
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
  const schuljahresende = env['LERNTYP_SCHULJAHRESENDE'] || null;
  if (schuljahresende && (!/^\d{4}-\d{2}-\d{2}$/.test(schuljahresende) || Number.isNaN(Date.parse(schuljahresende)))) {
    throw new Error(`LERNTYP_SCHULJAHRESENDE muss ein Datum JJJJ-MM-TT sein, nicht „${schuljahresende}“.`);
  }
  const dbPath = env['LERNTYP_DB_PATH'] ?? './data/lerntyp.sqlite';
  return {
    port: zahl(env['PORT'], 3000),
    host: env['HOST'] ?? '0.0.0.0',
    dbPath,
    schuljahresende,
    backupDir: env['LERNTYP_BACKUP_DIR'] ?? join(dirname(dbPath), 'backups'),
    backupTage: zahl(env['LERNTYP_BACKUP_TAGE'], 7),
    planer: env['LERNTYP_PLANER'] !== '0',
    logLevel: env['LERNTYP_LOG_LEVEL'] ?? (produktion ? 'info' : 'silent'),
    tokenSecret,
    corsOrigin: env['LERNTYP_CORS_ORIGIN'] || null,
    dataDir: env['LERNTYP_DATA_DIR'] ?? fileURLToPath(new URL('../../../data', import.meta.url)),
    trustProxy: env['LERNTYP_TRUST_PROXY'] === '1',
    lehrkraftTokenSekunden: zahl(env['LERNTYP_LEHRKRAFT_TOKEN_SEKUNDEN'], 8 * 3600),
    kindTokenSekunden: zahl(env['LERNTYP_KIND_TOKEN_SEKUNDEN'], 12 * 3600),
    rateLimit: {
      global: zahl(env['LERNTYP_RATE_GLOBAL'], 3000), // eine ganze Klasse teilt sich oft eine Schul-IP (NAT)
      anmeldung: zahl(env['LERNTYP_RATE_ANMELDUNG'], 10),
      beitritt: zahl(env['LERNTYP_RATE_BEITRITT'], 30),
      ereignisse: zahl(env['LERNTYP_RATE_EREIGNISSE'], 300),
    },
    produktion,
  };
}
