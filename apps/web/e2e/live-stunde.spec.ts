import { expect, test } from '@playwright/test';
import { HINWEIS, fremdeHosts, kindBeitreten, klasse, lehrkraftAnmelden, neueHauptstunde, neuesTablet, serverEreignisse, tonCheck, ueberzeugung } from './live-helfer';

test('Cockpit und drei Tablets: Freigabe wirkt über den Live-Kanal auf allen Geräten', async ({ browser, page }) => {
  test.setTimeout(120_000);
  const fremd: string[] = [];
  fremdeHosts(page, fremd);
  const aliasse = klasse().aliasse.slice(0, 3);

  await lehrkraftAnmelden(page);
  const code = await neueHauptstunde(page);
  await expect(page.getByTestId('hinweis-lernbegleitung')).toHaveText(HINWEIS);

  const tablets = [];
  for (const alias of aliasse) {
    const t = await neuesTablet(browser);
    fremdeHosts(t.page, fremd);
    await kindBeitreten(t.page, code, alias);
    await tonCheck(t.page);
    for (const id of ['U1', 'U2', 'U3'] as const) await ueberzeugung(t.page, id);
    await expect(t.page.getByTestId('schritt-warten')).toBeVisible();
    tablets.push(t);
  }

  // Live-Fortschritt nur auf dem Lehrkraftgerät: drei Kinder, keine Prozentzeichen
  await expect(page.getByTestId('live-zeile')).toHaveCount(3);
  await expect(page.getByTestId('live-anzahl')).toContainText('3 von 12');
  await expect(page.getByTestId('live-liste')).not.toContainText('%');
  for (const alias of aliasse) await expect(page.locator(`[data-testid="live-zeile"][data-alias="${alias}"]`)).toContainText('wartet');

  // Freigabe: alle Tablets wechseln ohne Zutun zur ersten Vorlieben-Frage
  await page.getByTestId('phase-weiter').click();
  for (const t of tablets) await expect(t.page.getByTestId('schritt-vorliebe')).toHaveAttribute('data-item', 'V1', { timeout: 15_000 });
  await expect(page.getByTestId('phase-vorlieben')).toHaveAttribute('aria-current', 'step');
  for (const alias of aliasse) await expect(page.locator(`[data-testid="live-zeile"][data-alias="${alias}"]`)).toContainText('Fragen');
  await expect(page.getByTestId('live-liste')).not.toContainText('%');

  for (const t of tablets) await t.context.close();
  expect(fremd).toEqual([]);
});

test('Offline: Kind arbeitet ohne Netz weiter, nach dem Netz hat der Server alle Ereignisse genau einmal', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const fremd: string[] = [];
  const alias = klasse().aliasse[3] ?? '';
  const lehr = await neuesTablet(browser);
  await lehrkraftAnmelden(lehr.page);
  const code = await neueHauptstunde(lehr.page);

  const { context, page } = await neuesTablet(browser);
  fremdeHosts(page, fremd);
  await kindBeitreten(page, code, alias);
  await tonCheck(page);
  await ueberzeugung(page, 'U1');

  await context.setOffline(true);
  await ueberzeugung(page, 'U2');
  await ueberzeugung(page, 'U3');
  await expect(page.getByTestId('schritt-warten')).toBeVisible(); // die Oberfläche läuft auf den lokalen Ereignissen weiter
  const dazwischen = (await serverEreignisse(request, code, alias)).filter((e) => e.typ === 'ueberzeugung_beantwortet');
  expect(dazwischen.length).toBeLessThan(3);

  await context.setOffline(false);
  await expect
    .poll(async () => (await serverEreignisse(request, code, alias)).filter((e) => e.typ === 'ueberzeugung_beantwortet').length, { timeout: 60_000 })
    .toBe(3);
  const alle = await serverEreignisse(request, code, alias);
  expect(new Set(alle.map((e) => e.id)).size).toBe(alle.length);
  const seqs = alle.map((e) => e.client_seq).sort((a, b) => a - b);
  expect(seqs).toEqual(seqs.map((_, i) => i)); // lückenlos, jede Nummer einmal
  expect(fremd).toEqual([]);
  await context.close();
  await lehr.context.close();
});

test('Resume: zweites Tablet mit demselben Alias macht beim nächsten Schritt weiter', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const alias = klasse().aliasse[4] ?? '';
  const lehr = await neuesTablet(browser);
  await lehrkraftAnmelden(lehr.page);
  const code = await neueHauptstunde(lehr.page);

  const a = await neuesTablet(browser);
  await kindBeitreten(a.page, code, alias);
  await tonCheck(a.page);
  await ueberzeugung(a.page, 'U1');
  await ueberzeugung(a.page, 'U2');
  await expect(a.page.getByTestId('schritt-ueberzeugung')).toHaveAttribute('data-item', 'U3');
  await expect.poll(async () => (await serverEreignisse(request, code, alias)).filter((e) => e.typ === 'ueberzeugung_beantwortet').length).toBe(2);

  const b = await neuesTablet(browser);
  await kindBeitreten(b.page, code, alias);
  await expect(b.page.getByTestId('schritt-start')).toHaveCount(0); // Ton-Check ist schon erledigt
  await expect(b.page.getByTestId('schritt-ueberzeugung')).toHaveAttribute('data-item', 'U3');
  await ueberzeugung(b.page, 'U3');
  await expect(b.page.getByTestId('schritt-warten')).toBeVisible();

  await expect.poll(async () => (await serverEreignisse(request, code, alias)).filter((e) => e.typ === 'ueberzeugung_beantwortet').length).toBe(3);
  const alle = await serverEreignisse(request, code, alias);
  const seqs = alle.map((e) => e.client_seq).sort((x, y) => x - y);
  expect(seqs).toEqual(seqs.map((_, i) => i));
  for (const t of [a, b, lehr]) await t.context.close();
});

test('Cockpit: Hinweis in jeder Ansicht, keine Prozentwerte in der Live-Liste, Einwilligung und Lernausweise', async ({ page }) => {
  test.setTimeout(120_000);
  const fremd: string[] = [];
  fremdeHosts(page, fremd);
  const k = klasse();
  await lehrkraftAnmelden(page);
  const code = await neueHauptstunde(page);

  for (const tab of ['steuern', 'beamer', 'profile', 'klasse']) {
    await page.getByTestId(`tab-${tab}`).click();
    await expect(page.getByTestId('hinweis-lernbegleitung')).toHaveText(HINWEIS);
  }
  await page.getByTestId('tab-steuern').click();
  await expect(page.getByTestId('live-liste')).not.toContainText('%');

  // Einwilligung je Alias
  await page.getByTestId('tab-klasse').click();
  const alias = k.aliasse[5] ?? '';
  // Chromium- und WebKit-Projekt teilen sich denselben Test-Server: Ausgangszustand nicht annehmen,
  // sondern umschalten, vom Server zurücklesen und am Ende wiederherstellen.
  const box = page.getByTestId(`einwilligung-${alias}`);
  const vorher = await box.isChecked();
  await box.setChecked(!vorher);
  await expect(box).toBeChecked({ checked: !vorher });
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('tab-klasse').click();
  await expect(page.getByTestId(`einwilligung-${alias}`)).toBeChecked({ checked: !vorher }); // vom Server gelesen
  await page.getByTestId(`einwilligung-${alias}`).setChecked(vorher);
  await expect(page.getByTestId(`einwilligung-${alias}`)).toBeChecked({ checked: vorher });

  // Lernausweise: ein Ausweis je Alias mit QR (Sitzungscode + Alias, kein Name)
  await page.getByTestId('ausweise-drucken').click();
  await expect(page.getByTestId('ausweis')).toHaveCount(k.aliasse.length);
  await expect(page.getByTestId('hinweis-lernbegleitung')).toHaveText(HINWEIS);
  const qr = page.locator(`[data-testid="ausweis"][data-alias="${alias}"] [data-testid="qr-code"]`);
  await expect(qr).toHaveAttribute('data-qr', `lerntyp1|${code}|${alias}`);
  expect(fremd).toEqual([]);
});

test('Falscher Zugangscode wird abgewiesen', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('rolle-lehrkraft').click();
  await page.getByTestId('anmeldung-code').fill('XXXX-XXXX-XXXX-XXXX');
  await page.getByTestId('anmeldung-los').click();
  await expect(page.getByTestId('anmeldung-fehler')).toBeVisible();
});
