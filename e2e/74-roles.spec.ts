import { expect, test } from '@playwright/test';
import { signIn, signInAs } from './helpers.ts';

test('roles: six, read only; an account shows why it may do what', async ({ page, browser }) => {
  await signIn(page);
  await page.goto('/app/einstellungen/rollen');
  const table = page.getByRole('table', { name: 'Rollen' });
  await expect(table.locator('tbody tr')).toHaveCount(6);
  await table.getByRole('row').filter({ has: page.getByText('Büro', { exact: true }) }).focus();
  await page.keyboard.press('Enter');
  const office = page.getByRole('dialog', { name: 'Büro' });
  await expect(office.locator('dt', { hasText: 'Personalfälle' })).toHaveCount(0);
  await expect(office.locator('dt', { hasText: 'Sitzungen' })).toBeVisible();
  await page.keyboard.press('Escape');
  await table.getByRole('row').filter({ hasText: 'Ersatz im Einsatz' }).click();
  await expect(page.getByRole('dialog', { name: 'Ersatz im Einsatz' })).toContainText('Nur Sitzungen, zu denen die Person eingeladen ist.');
  await page.keyboard.press('Escape');

  const guest = await signInAs(page, browser, 'SBV und JAV', 'sina@example.org', 'Sina Gast');
  await page.goto('/app/einstellungen/zugaenge');
  await expect(page.getByRole('button', { name: 'Zugang anlegen' })).toHaveCount(0);
  await page.getByRole('row').filter({ hasText: 'Erika Mustermann' }).click();
  await expect(page.getByRole('dialog', { name: 'Erika Mustermann' }).getByRole('listitem').filter({ hasText: 'Vorsitz' })).toContainText('aus dem Amt');

  // A guest sees the meetings and the own account, nothing else.
  await guest.goto('/app/');
  await expect(guest.getByText('Du siehst hier die Sitzungen, zu denen Du eingeladen bist.')).toBeVisible();
  await expect(guest.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link')).toHaveText(['Übersicht', 'Sitzungen']);
  await guest.context().close();
});
