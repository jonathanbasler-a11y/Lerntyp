import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { EventEnvelope } from '@lerntyp/shared';

export { HINWEIS } from './helfer';

interface KlasseDatei {
  zugangscode: string;
  aliasse: string[];
  api: string;
}

/** Klasse, die `scripts/e2e-api.ts` für die Live-Tests angelegt hat (Wegwerf-Datenbank). */
export const klasse = (): KlasseDatei => JSON.parse(readFileSync(join(tmpdir(), 'lerntyp-e2e-live', 'klasse.json'), 'utf8')) as KlasseDatei;

/** Merkt Anfragen an fremde Hosts (alles außer localhost/127.0.0.1). */
export function fremdeHosts(page: Page, liste: string[]): void {
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http')) liste.push(u.host);
  });
}

export async function lehrkraftAnmelden(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('rolle-lehrkraft').click();
  await page.getByTestId('anmeldung-code').fill(klasse().zugangscode);
  await page.getByTestId('anmeldung-los').click();
  await expect(page.getByTestId('sitzungswahl')).toBeVisible();
}

/** Legt eine Hauptstunde an und gibt den Sitzungscode zurück. */
export async function neueHauptstunde(page: Page): Promise<string> {
  await page.getByTestId('neue-haupt').click();
  await expect(page.getByTestId('cockpit')).toBeVisible();
  const code = (await page.getByTestId('sitzungscode').textContent()) ?? '';
  expect(code).not.toBe('');
  return code;
}

export async function kindBeitreten(page: Page, code: string, alias: string): Promise<void> {
  await page.goto('/');
  await page.getByTestId('rolle-kind').click();
  await page.getByTestId('beitritt-code').fill(code);
  await page.getByTestId('beitritt-alias').fill(alias);
  await page.getByTestId('beitritt-los').click();
  await expect(page.getByTestId('kind-bildschirm')).toBeVisible();
}

export async function neuesTablet(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  return { context, page: await context.newPage() };
}

export async function ueberzeugung(page: Page, id: 'U1' | 'U2' | 'U3'): Promise<void> {
  await expect(page.getByTestId('schritt-ueberzeugung')).toHaveAttribute('data-item', id);
  await page.getByTestId('u-weiss_nicht').click();
}

export async function tonCheck(page: Page): Promise<void> {
  await expect(page.getByTestId('schritt-start')).toBeVisible();
  await expect(page.getByTestId('audio-weiter')).toBeEnabled();
  await page.getByTestId('audio-weiter').click();
}

/** Alle beim Server gespeicherten Ereignisse eines Alias (über den Beitritt: Resume liefert sie). */
export async function serverEreignisse(request: APIRequestContext, code: string, alias: string): Promise<EventEnvelope[]> {
  const r = await request.post(`${klasse().api}/api/beitritt`, { data: { sitzungscode: code, alias } });
  expect(r.ok()).toBe(true);
  return ((await r.json()) as { resume: { ereignisse: EventEnvelope[] } }).resume.ereignisse;
}
