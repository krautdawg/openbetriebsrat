import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

const ROUTES = [
  '/', '/anfragen', '/sitzungen', '/beschluesse', '/gremium', '/gremium/amtszeit', '/einlesen', '/einstellungen/betriebsrat', '/einstellungen/loeschen', '/aufgaben', '/personen', '/kommunikation', '/dokumente',
  '/einstellungen', '/einstellungen/email', '/einstellungen/datenschutz', '/einstellungen/export',
  '/einstellungen/felder', '/einstellungen/sicherheit', '/einstellungen/zugaenge', '/einstellungen/rollen', '/einstellungen/api', '/einstellungen/webhooks', '/einstellungen/protokoll', '/einstellungen/agenten',
];

/** Serious and critical WCAG 2.2 A/AA findings on the page as it is now, in both themes at 390 and 1280 px; and nothing scrolls sideways. */
async function audit(page: Page, route: string) {
  const found: string[] = [];
  for (const width of [390, 1280]) for (const colorScheme of ['dark', 'light'] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) found.push(`${route} ${width} scrolls sideways`);
    found.push(...violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${route} ${width} ${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`));
  }
  return found;
}

test('accessibility: no serious or critical axe findings on any admin route', async ({ page }) => {
  test.setTimeout(420_000);
  await signIn(page);
  const found: string[] = [];
  for (const route of ROUTES) {
    await page.goto(`/app${route}`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('main h1, main h2').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Feedback' })).toBeVisible();
    found.push(...(await audit(page, route)));
  }
  expect(found).toEqual([]);
});

test('accessibility: sign-in, landing page and an open person sheet', async ({ page }) => {
  // Not signed in yet: the sign-in page first.
  await page.goto('/app/anmelden');
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
  const found = await audit(page, '/anmelden');
  for (const lang of ['de', 'en']) {
    await page.goto(`/?lang=${lang}`);
    found.push(...(await audit(page, `landing ${lang}`)));
  }
  await page.context().clearCookies();
  await signIn(page);
  await page.goto('/app/personen?neu=1');
  await expect(page.getByRole('dialog')).toBeVisible();
  found.push(...(await audit(page, 'person sheet')));
  expect(found).toEqual([]);
});

test('keyboard: skip link first, palette opens and closes from the keyboard', async ({ page }) => {
  await signIn(page);
  await page.goto('/app/personen');
  await expect(page.getByRole('heading', { name: 'Personen', level: 1 })).toBeVisible();
  // From the top of the document, as after a fresh page load.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Zum Inhalt springen' })).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Zum Inhalt springen' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog');
  await expect(palette).toBeVisible();
  await page.keyboard.type('Unterlagen');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app\/dokumente$/);
  await expect(palette).toBeHidden();
});
