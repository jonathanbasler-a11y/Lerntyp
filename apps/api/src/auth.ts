import { createHmac, randomInt, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';

/** Ohne I, L, O, 0, 1: gut vorlesbar und abtippbar. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function zufallsZeichen(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[randomInt(ALPHABET.length)]!;
  return s;
}

/** Normalisiert eingegebene Codes: Großbuchstaben, ohne Leerzeichen und Bindestriche. */
export const normalisiereCode = (code: string): string => code.toUpperCase().replace(/[\s-]+/g, '');

// ---------------------------------------------------------------------------
// Lehrkraft-Zugangscode (03 §8): `KLASSE-XXXX-XXXX-XXXX`; die ersten vier Zeichen sind die öffentliche Klassen-ID,
// der Rest ist das Geheimnis (60 Bit). Gespeichert wird nur der scrypt-Hash.
// ---------------------------------------------------------------------------

export function neuerZugangscode(): { klasseId: string; code: string } {
  const klasseId = zufallsZeichen(4);
  const geheim = zufallsZeichen(12);
  return { klasseId, code: `${klasseId}-${geheim.slice(0, 4)}-${geheim.slice(4, 8)}-${geheim.slice(8)}` };
}

export function zerlegeZugangscode(eingabe: string): { klasseId: string; code: string } | null {
  const n = normalisiereCode(eingabe);
  if (!/^[A-Z0-9]{16}$/.test(n)) return null;
  return { klasseId: n.slice(0, 4), code: n };
}

const SCRYPT_N = 16384;

export function hashZugangscode(code: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(normalisiereCode(code), salt, 32, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function pruefeZugangscode(code: string, gespeichert: string): boolean {
  const [art, n, salt, hash] = gespeichert.split('$');
  if (art !== 'scrypt' || !n || !salt || !hash) return false;
  const erwartet = Buffer.from(hash, 'base64url');
  const ist = scryptSync(normalisiereCode(code), Buffer.from(salt, 'base64url'), erwartet.length, { N: Number(n) });
  return timingSafeEqual(ist, erwartet);
}

// ---------------------------------------------------------------------------
// Tokens: base64url(JSON) + "." + HMAC-SHA256; mit Ablaufzeit.
// ---------------------------------------------------------------------------

export type TokenInhalt =
  | { r: 'lehrkraft'; k: string; exp: number }
  | { r: 'kind'; k: string; s: string; a: string; exp: number };

const sign = (secret: string, body: string): string => createHmac('sha256', secret).update(body).digest('base64url');

export function erzeugeToken(secret: string, inhalt: TokenInhalt): string {
  const body = Buffer.from(JSON.stringify(inhalt)).toString('base64url');
  return `${body}.${sign(secret, body)}`;
}

export function pruefeToken(secret: string, token: string, jetztMs: number = Date.now()): TokenInhalt | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const erwartet = Buffer.from(sign(secret, body));
  const ist = Buffer.from(sig);
  if (erwartet.length !== ist.length || !timingSafeEqual(erwartet, ist)) return null;
  try {
    const inhalt = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenInhalt;
    if (typeof inhalt.exp !== 'number' || inhalt.exp * 1000 < jetztMs) return null;
    if (inhalt.r !== 'lehrkraft' && inhalt.r !== 'kind') return null;
    return inhalt;
  } catch {
    return null;
  }
}
