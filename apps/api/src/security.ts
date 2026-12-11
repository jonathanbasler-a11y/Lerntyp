/** Sicherheits-Header (03 §8). Die API liefert nur JSON und SSE und lädt nichts nach. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * CSP für die ausgelieferte Web-App (03 §8): nur eigene Origin, `connect-src` nur die eigene API-Origin.
 * Gedacht für den Webserver (Caddy/nginx) bzw. statische Antworten; `apiOrigin` leer = gleiche Origin.
 */
export function frontendCsp(apiOrigin = ''): string {
  const connect = ["'self'", apiOrigin].filter(Boolean).join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

export const SICHERHEITS_HEADER: Record<string, string> = {
  'content-security-policy': API_CSP,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-resource-policy': 'same-site',
};
