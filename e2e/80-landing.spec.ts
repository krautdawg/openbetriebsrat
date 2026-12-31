import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

// The landing page at /, phone first, without JavaScript (decision D14).

test.use({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });

test('landing: the first screen says what, for whom and what next, and leads into the demo', async ({ page, browser }) => {
  await signIn(page); // an install with an organisation; a fresh one sends / to the setup
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  const visitor = await ctx.newPage();
  const foreign: string[] = [];
  visitor.on('request', (r) => {
    if (new URL(r.url()).hostname !== 'localhost') foreign.push(r.url());
  });
  await visitor.goto('/');
  await expect(visitor.locator('html')).toHaveAttribute('lang', 'de');
  const h1 = visitor.getByRole('heading', { level: 1 });
  await expect(h1).toContainText('Sagt Ihr nichts, heißt das');
  await expect(h1.getByText('Sagt Ihr nichts, heißt das')).toBeInViewport(); // the h1 itself has no box (display: contents)
  const cta = visitor.getByRole('link', { name: 'Demo öffnen' }).first();
  await expect(cta).toBeInViewport();
  expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(visitor.getByRole('heading', { level: 2, name: 'Wer den Server betreibt, kommt an die Daten' })).toBeVisible();
  expect(foreign).toEqual([]);

  // The first screen works without a script: the word fills up, and an answer of their own replaces it.
  await visitor.getByText('Di 23.').first().click();
  await expect(visitor.getByText('Vorbei: Eure Zustimmung gilt als erteilt')).toBeVisible();
  await visitor.getByText('Mo 22.').first().click();
  await expect(visitor.getByText('Heute ist der letzte Tag')).toBeVisible();
  await visitor.getByLabel('Nein beschließen und übergeben').check();
  await expect(visitor.getByText('Eure Antwort ist angekommen')).toBeVisible();
  await expect(h1).toContainText('Sagt Ihr es selbst, zählt Euer');

  // Without JavaScript the app cannot route on to its sign-in; the link itself must reach the app.
  await cta.click();
  await expect(visitor).toHaveURL(/\/app\/$/);
  await ctx.close();
});

test('landing: the English page is its own copy and switches back', async ({ page }) => {
  await signIn(page);
  await page.context().clearCookies();
  await page.goto('/?lang=en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('If you say nothing, it means');
  // "Yes" is wider than "Ja": it must neither push the page sideways nor lie over the days.
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.locator('html').evaluate((e) => e.scrollWidth)).toBeLessThanOrEqual(width);
    const word = (await page.getByRole('img', { name: 'Yes' }).first().boundingBox())!, days = (await page.getByRole('group').first().boundingBox())!;
    expect(word.x + word.width <= days.x || word.y + word.height <= days.y).toBe(true);
  }
  await expect(page.getByRole('link', { name: 'Open the demo' }).first()).toHaveAttribute('href', '/app/');
  await page.getByRole('link', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sagt Ihr nichts, heißt das');
});
