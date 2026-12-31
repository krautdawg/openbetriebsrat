import { existsSync, readFileSync } from 'node:fs';
import { test } from '@playwright/test';
import { signIn } from './helpers.ts';

/** Pictures for the look at the screens, not a test: SHOTS=<folder> npx playwright test 00-skeleton 98-shots. gallery.html and mail-*.html in that folder are shown too. */
const S = process.env.SHOTS;
test.skip(!S);
test('shots', async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page);
  const shoot = async (name: string) => {
    for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${S}/${name}-${width}-${colorScheme}.png`, fullPage: true });
    }
  };
  for (const [name, path] of [['overview', '/'], ['council-settings', '/einstellungen/betriebsrat'], ['roles', '/einstellungen/rollen'], ['users', '/einstellungen/zugaenge']] as const) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/app${path}`);
    await page.waitForLoadState('networkidle');
    await shoot(name);
  }
  if (existsSync(`${S}/gallery.html`)) {
    await page.goto('/app/einstellungen/rollen');
    await page.locator('.page table').waitFor();
    await page.evaluate((html) => { document.querySelector('.page')!.innerHTML = html; }, readFileSync(`${S}/gallery.html`, 'utf8'));
    await shoot('gallery');
  }
  await page.route('**/api/v1/council/me', (r) => r.fulfill({ json: { setUp: false, mandate: null, office: 'chair', meetings: [] } }));
  await page.goto('/app/');
  await page.getByText('Vorsitz', { exact: true }).click();
  await shoot('setup-1');
  const next = () => page.getByRole('button', { name: 'Weiter' }).click();
  await next();
  await page.getByLabel('Arbeitgeber').fill('Beispielwerk GmbH');
  await page.getByLabel('Betrieb', { exact: true }).fill('Werk Nord');
  await next();
  await page.getByLabel('Bundesland').selectOption({ label: 'Bayern' });
  await shoot('setup-3');
  await next();
  await page.getByText('Ja, mehr als zwanzig').click();
  await next();
  await shoot('setup-5');
  await page.getByLabel('Sitze', { exact: true }).fill('9');
  await page.getByText('Personenwahl', { exact: true }).click();
  await page.getByLabel('Amtszeit seit').fill('2026-05-01');
  await page.getByLabel('Regelmäßiges Ende').fill('2030-05-31');
  await next();
  await shoot('setup-6');
  for (const lang of ['de', 'en']) for (const m of ['invitation', 'case']) {
    if (!existsSync(`${S}/mail-${m}-${lang}.html`)) continue;
    await page.goto(`file://${S}/mail-${m}-${lang}.html`);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: `${S}/mail-${m}-${lang}-${colorScheme}.png`, fullPage: true });
    }
  }
});
