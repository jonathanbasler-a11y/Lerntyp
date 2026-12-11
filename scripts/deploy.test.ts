import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frontendCsp } from '../apps/api/src/security';

const lies = (rel: string) => readFileSync(resolve(__dirname, '..', rel), 'utf8');

describe('deploy/', () => {
  const caddy = lies('deploy/Caddyfile');
  it('Caddyfile trägt dieselbe CSP wie frontendCsp()', () => {
    expect(caddy).toContain(`Content-Security-Policy "${frontendCsp()}"`);
  });
  it('Caddyfile leitet /api ohne Pufferung (SSE) an die API und setzt die Sicherheits-Header', () => {
    expect(caddy).toMatch(/handle \/api\/\*[\s\S]*reverse_proxy api:3000[\s\S]*flush_interval -1/);
    for (const h of ['X-Content-Type-Options nosniff', 'X-Frame-Options DENY', 'Referrer-Policy no-referrer', 'Permissions-Policy']) expect(caddy).toContain(h);
  });
  it('Compose: Dienste web und api, Volume data, Token-Geheimnis ist Pflicht', () => {
    const c = lies('deploy/docker-compose.yml');
    expect(c).toMatch(/^ {2}api:/m);
    expect(c).toMatch(/^ {2}web:/m);
    expect(c).toMatch(/^volumes:\n {2}data:/m);
    expect(c).toContain('LERNTYP_TOKEN_SECRET: ${LERNTYP_TOKEN_SECRET:?');
  });
  it('.env.example enthält keine echten Geheimnisse', () => {
    expect(lies('deploy/.env.example')).toMatch(/^LERNTYP_TOKEN_SECRET=$/m);
  });
});
