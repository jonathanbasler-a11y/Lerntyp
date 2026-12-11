import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const LIVE_PORT = 4174;
const API_PORT = 3100;
const BASE = '/Lerntyp/';
const LIVE = /live-.*\.spec\.ts/;

const ipad = { ...devices['iPad (gen 7)'] };

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off' },
  projects: [
    // Lokal ist nur Chromium vorinstalliert: iPad-Viewport, Chromium-Engine.
    { name: 'chromium-ipad', testIgnore: LIVE, use: { ...ipad, browserName: 'chromium' } },
    // Live-Modus gegen die lokale API (Wegwerf-Datenbank); ohne Service Worker, damit „offline“ nur das Netz betrifft.
    { name: 'chromium-ipad-live', testMatch: LIVE, use: { ...ipad, browserName: 'chromium', baseURL: `http://localhost:${LIVE_PORT}`, serviceWorkers: 'block' } },
    ...(process.env.CI
      ? [
          { name: 'webkit-ipad', testIgnore: LIVE, use: { ...ipad } },
          { name: 'webkit-ipad-live', testMatch: LIVE, use: { ...ipad, baseURL: `http://localhost:${LIVE_PORT}`, serviceWorkers: 'block' as const } },
        ]
      : []),
  ],
  webServer: [
    {
      command: `npm run build -w @lerntyp/web && npm run preview -w @lerntyp/web -- --port ${PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT}${BASE}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { BASE_PATH: BASE },
    },
    {
      command: 'npx tsx scripts/e2e-api.ts',
      cwd: '../..',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { E2E_API_PORT: String(API_PORT) },
    },
    {
      command: `npm run build:live -w @lerntyp/web && npm run preview -w @lerntyp/web -- --port ${LIVE_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${LIVE_PORT}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { OUT_DIR: 'dist-live', E2E_API_PROXY: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
