import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('GET /api/health', () => {
  it('antwortet mit status ok', async () => {
    const app = await buildApp({ config: { dbPath: ':memory:', tokenSecret: 'test-geheimnis-test-geheimnis-123' } });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', db: 'ok' });
    await app.close();
  });
});
