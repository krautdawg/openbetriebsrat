import { expect, test } from '@playwright/test';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { saveAdmin } from './helpers.ts';

test('first run: set up the works council, use the command palette, rename it, log out and back in', async ({ page }) => {
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: 'Betriebsrat einrichten' })).toBeVisible();
  await page.getByLabel('Name des Betriebsrats').fill('Betriebsrat Beispielwerk');
  await page.getByLabel('Dein Name').fill('Erika Mustermann');
  await page.getByLabel('E-Mail').fill('erika@example.org');
  await page.getByLabel('Passwort').fill('korrekt-pferd-batterie');
  await page.getByRole('button', { name: 'Betriebsrat anlegen' }).click();

  // The council's own questions, one per screen; nothing else opens before they are answered.
  const next = () => page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByRole('heading', { name: 'Welches Amt hast Du?' })).toBeFocused();
  await next();
  await expect(page.getByRole('heading', { name: 'Welches Amt hast Du?' })).toBeVisible(); // an answer is needed
  await page.getByText('Vorsitz', { exact: true }).click();
  await next();
  await page.getByLabel('Arbeitgeber').fill('Beispielwerk GmbH');
  await page.getByLabel('Betrieb', { exact: true }).fill('Werk Nord');
  await next();
  await page.getByLabel('Bundesland').selectOption({ label: 'Bayern' });
  await expect(page.getByLabel(/Mariä Himmelfahrt/)).toBeVisible();
  await page.getByLabel('Bundesland').selectOption({ label: 'Nordrhein-Westfalen' });
  await expect(page.getByLabel(/Mariä Himmelfahrt/)).toHaveCount(0);
  await next();
  await page.getByText('Ja, mehr als zwanzig').click();
  await next();
  await page.getByLabel('Sitze', { exact: true }).fill('8');
  await page.getByText('Personenwahl', { exact: true }).click();
  await page.getByLabel('Amtszeit seit').fill('2026-05-01');
  await page.getByLabel('Regelmäßiges Ende').fill('2030-05-31');
  await next();
  await page.getByText('Wir selbst', { exact: true }).click();
  await page.getByRole('button', { name: 'Einrichtung abschließen' }).click();
  // Eight seats do not exist: back to that question, with everything still there.
  await expect(page.getByRole('heading', { name: 'Wie ist Euer Betriebsrat gewählt?' })).toBeVisible();
  await expect(page.getByLabel('Amtszeit seit')).toHaveValue('2026-05-01');
  await page.getByLabel('Sitze', { exact: true }).fill('9');
  await next();
  await page.getByRole('button', { name: 'Einrichtung abschließen' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toContainText('Erika');
  // The second factor is recommended, calmly, as one row of the open work.
  const hint = page.getByRole('link', { name: 'Passkey einrichten: Zweiten Faktor einrichten' });
  await expect(hint).toBeVisible();

  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Befehl oder Suche' }).fill('einst');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: /Betriebsrat Beispielwerk.*bearbeiten/ }).click();
  await page.getByLabel('Name des Betriebsrats').fill('Betriebsrat Werk Nord');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Betriebsrat Werk Nord.*bearbeiten/ })).toBeVisible();
  await expect(page.locator('.rail-org')).toContainText('Betriebsrat Werk Nord');

  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
  await page.getByLabel('E-Mail').fill('erika@example.org');
  await page.getByLabel('Passwort').fill('korrekt-pferd-batterie');
  // Signing out dropped what the last account loaded: nothing shows before the server has answered again.
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route('**/api/v1/council/me', async (r) => { await held; await r.continue(); });
  const asked = page.waitForRequest('**/api/v1/council/me');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await asked;
  await expect(page.locator('.shell')).toHaveCount(0);
  answer();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Erika');

  await hint.click();
  await expect(page.getByText('Status: nicht eingerichtet')).toBeVisible();
  await page.getByRole('button', { name: 'Jetzt einrichten' }).click();
  await page.getByLabel('Dein Passwort zur Bestätigung').fill('korrekt-pferd-batterie');
  await page.getByRole('button', { name: 'Weiter' }).click();
  const secret = (await page.locator('code.token-once').innerText()).replace(/\s+/g, '');
  await page.getByLabel('2. Code aus der App').fill(codeAt(secret, currentStep()));
  await page.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(page.getByText('Wiederherstellungscodes')).toBeVisible();
  await expect(page.locator('.recovery-codes li')).toHaveCount(10);
  await expect(page.getByText('Status: eingerichtet')).toBeVisible();
  saveAdmin({ secret, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
});
