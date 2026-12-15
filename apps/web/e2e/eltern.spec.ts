import { expect, test } from '@playwright/test';
import { SCHNELL, alsKind, bisParcours, freigeben, stationSpielen } from './helfer';

test('Ergebnis für Eltern: Profil, beobachtetes Verhalten, Dauer, Antworten – ohne Wertung', async ({ page }) => {
  test.setTimeout(300_000);
  await alsKind(page, SCHNELL);
  await bisParcours(page);
  await stationSpielen(page, 's1', { ziel: 3, beispiel: true, fehlerBei: 2, strategien: ['beispiele'] });
  await stationSpielen(page, 's2', { ziel: 4, fehlerBei: 3, strategien: ['mischen'] });
  await stationSpielen(page, 's3', { ziel: 5, strategien: ['doppelt_merken'] });
  await freigeben(page);
  await expect(page.getByTestId('schritt-profil')).toBeVisible();
  await page.getByTestId('passt-3').click();
  await expect(page.getByRole('heading', { name: 'Fertig für heute' })).toBeVisible();

  await page.getByTestId('demo-lehrkraft').click();
  await page.getByTestId('tab-profile').click();
  await page.getByTestId('profil-alias-Fuchs-27').click();
  await page.getByRole('button', { name: 'Ergebnis für Eltern' }).click();

  const blatt = page.getByTestId('eltern-blatt');
  await expect(blatt).toBeVisible();
  await expect(page.getByTestId('eltern-alias')).toContainText('Fuchs-27');
  await expect(page.getByTestId('eltern-demo-hinweis')).toHaveText('Demo – nichts gespeichert. Keine Bewertung und keine Einordnung des Kindes.');
  await expect(page.getByTestId('eltern-hinweis')).toHaveText('Nur zur Lernbegleitung – nicht für die Grundschulempfehlung oder Kompass 4.');
  expect(await blatt.getByTestId('profil-karte').count()).toBeGreaterThanOrEqual(1);
  await expect(blatt.getByTestId('profil-superkraft')).toBeVisible();
  await expect(blatt.getByTestId('profil-tipp')).toBeVisible();
  await expect(page.getByTestId('eltern-beobachtet')).toContainText('Hat das Musterbeispiel geöffnet.');
  await expect(page.getByTestId('eltern-beobachtet')).toContainText('Hat einen Tipp genutzt.');
  await expect(page.getByTestId('eltern-beobachtet')).toContainText('Hat nach einem Fehler weiter probiert.');
  await expect(page.getByTestId('eltern-dauer').locator('li').first()).toContainText(/Minute/);
  await expect(page.getByTestId('eltern-antworten')).toContainText('Passt ziemlich gut');
  await expect(page.getByRole('button', { name: 'Als PDF speichern' })).toBeVisible();

  const text = await blatt.innerText();
  expect(text).not.toContain('%');
  expect(text).not.toContain('Vorliebe');
  expect(text).not.toContain('Typ');
  expect(text).not.toMatch(/Punkte|Prozent|verbessert|besser als|Ranking|Note\b/);

  // Druck: Knöpfe und Demo-Rahmen verschwinden, das Blatt bleibt
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('demo-banner')).toBeHidden();
  await expect(page.getByTestId('eltern-pdf')).toBeHidden();
  await expect(blatt).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  await page.getByTestId('eltern-zurueck').click();
  await expect(page.getByTestId('profil-ansicht')).toBeVisible();
});
