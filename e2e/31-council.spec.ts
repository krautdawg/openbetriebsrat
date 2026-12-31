import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { sql } from 'kysely';
import type { Db } from '../src/server/db.ts';
import { addDays } from '../src/shared/dates.ts';
import { PASSWORD, signIn, stepUp, withDb } from './helpers.ts';

test.describe.configure({ mode: 'serial' });
const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Berlin' });
const german = (day: string) => day.split('-').reverse().join('.');

/** The other specs share this council: their mandates step aside for the worked example and come back after it. */
const NOWHERE = '00000000-0000-0000-0000-000000000000';
let term: { id: string; values: object };
const past = (work: (tx: Db) => Promise<unknown>) => withDb((db) => db.transaction().execute(async (tx) => {
  await sql`set local session_replication_role = replica`.execute(tx);
  await work(tx);
}));
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await page.close();
  await past(async (tx) => {
    const t = await tx.selectFrom('council_term').selectAll().where('active', '=', true).executeTakeFirstOrThrow();
    term = { id: t.id, values: { seats: t.seats, election: t.election, minority_gender: t.minority_gender, minority_min: t.minority_min } };
    await tx.updateTable('mandate').set({ term_id: NOWHERE }).where('id', 'not in', tx.selectFrom('council_office').select('mandate_id').where('office', '=', 'chair')).execute();
  });
});
test.afterAll(() => past(async (tx) => {
  const chair = tx.selectFrom('council_office').select('mandate_id').where('office', '=', 'chair');
  const mine = tx.selectFrom('mandate').select('id').where('term_id', '<>', NOWHERE).where('id', 'not in', chair);
  await tx.deleteFrom('absence').where('mandate_id', 'in', mine).execute();
  await tx.deleteFrom('council_office').where('mandate_id', 'in', mine).execute();
  await tx.deleteFrom('mandate').where('id', 'in', mine).execute();
  await tx.updateTable('mandate').set({ term_id: term.id }).where('term_id', '=', NOWHERE).execute();
  await tx.deleteFrom('council_term').where('id', '<>', term.id).execute();
  await tx.updateTable('council_term').set(term.values).where('id', '=', term.id).execute();
}));

const width = (page: Page, w: number) => page.setViewportSize({ width: w, height: 900 });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
const audit = async (page: Page) => {
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
  }
};
const row = (page: Page, list: string, name: string) => page.getByRole('list', { name: list, exact: true }).getByRole('listitem').filter({ hasText: name });
const add = async (page: Page, name: string, kind: string, list: string, place: number, gender: string) => {
  const sheet = page.getByRole('dialog', { name: 'Person eintragen' }), [first, last] = name.split(' ') as [string, string];
  await sheet.getByLabel('Mandat').selectOption(kind);
  await sheet.getByLabel('Vorname').fill(first);
  await sheet.getByLabel('Nachname').fill(last);
  await sheet.getByLabel('Liste', { exact: true }).fill(list);
  await sheet.getByLabel('Platz auf der Liste').fill(String(place));
  await sheet.getByLabel('Geschlecht').selectOption(gender);
  await sheet.getByRole('button', { name: 'Eintragen' }).click();
};

test('seven seats: the chair enters the council, the eighth member is refused, offices and accounts follow', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page);
  // Once for the whole file: codes used again within half a minute count as wrong ones and end the session.
  await stepUp(page);
  await width(page, 1280);
  await page.goto('/app/gremium/amtszeit');
  await page.getByRole('button', { name: 'Amtszeit ändern' }).click();
  await page.getByLabel('Sitze', { exact: true }).fill('7');
  await page.getByText('Listenwahl', { exact: true }).click();
  await page.getByLabel('Geschlecht in der Minderheit').selectOption('f');
  await page.getByLabel('Mindestsitze für dieses Geschlecht').fill('2');
  await page.getByRole('button', { name: 'Amtszeit speichern' }).click();
  await expect(page.getByText('Frauen, mindestens 2')).toBeVisible();

  await page.getByRole('link', { name: 'Zum Gremium' }).click();
  await expect(page.getByText('6 Sitze sind frei.')).toBeVisible();
  await page.getByRole('button', { name: 'Erika Mustermann' }).click();
  await page.getByRole('button', { name: 'Angaben ändern' }).click();
  await page.getByLabel('Liste', { exact: true }).fill('A');
  await page.getByLabel('Platz auf der Liste').fill('1');
  await page.getByLabel('Geschlecht', { exact: true }).selectOption('m');
  await page.getByRole('button', { name: 'Angaben speichern' }).click();
  await expect(page.getByRole('dialog').getByText('Liste A, Platz 1')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Person eintragen' }).click();
  for (const [name, list, place, gender] of [['Lena Probe', 'A', 2, 'f'], ['Hanno Probe', 'A', 3, 'm'], ['Paul Probe', 'A', 4, 'm'], ['Käthe Probe', 'B', 1, 'f'], ['Axel Probe', 'B', 2, 'm'], ['Bodo Probe', 'C', 1, 'm']] as const) {
    await add(page, name, 'member', list, place, gender);
    await expect(page.getByText(`${name} ist eingetragen.`)).toBeVisible();
  }
  await add(page, 'Acht Zuviel', 'member', 'C', 9, 'm');
  await expect(page.getByRole('alert')).toContainText('sind alle Sitze besetzt');
  // The input is still there: as a substitute the same person is fine, only not on a place somebody has.
  await add(page, 'Emil Probe', 'substitute', 'A', 4, 'm');
  await expect(page.getByRole('alert')).toBeVisible();
  await add(page, 'Emil Probe', 'substitute', 'A', 5, 'm');
  await expect(page.getByText('Emil Probe ist eingetragen.')).toBeVisible();
  await add(page, 'Gerd Probe', 'substitute', 'C', 2, 'm');
  await expect(page.getByText('Gerd Probe ist eingetragen.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('7 von 7 Sitzen sind besetzt. Frauen: 2, mindestens 2.')).toBeVisible();

  // The second office and an account for it: the link is there once.
  await page.getByRole('button', { name: 'Käthe Probe' }).click();
  await page.getByRole('button', { name: 'Amt übertragen' }).click();
  await page.getByRole('dialog').getByText('Stellvertretung', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Amt übertragen' }).click();
  await expect(page.getByRole('dialog').getByText(/^Stellvertretung, seit/)).toBeVisible();
  await page.getByRole('button', { name: 'Zugang einrichten' }).click();
  await page.getByRole('dialog').getByLabel('E-Mail-Adresse').fill(`kaethe.${Date.now()}@example.org`);
  await page.getByRole('button', { name: 'Einladung erstellen' }).click();
  const link = await page.locator('.token-once').innerText();
  expect(link).toContain('/einladung#');
  await page.keyboard.press('Escape');
  await expect(row(page, 'Mitglieder', 'Käthe Probe')).toContainText('Eingeladen');
  await page.reload();
  await page.getByRole('button', { name: 'Käthe Probe' }).click();
  await expect(page.locator('.token-once')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Neu einladen' })).toBeVisible();
  await page.keyboard.press('Escape');

  for (const w of [390, 1280]) {
    await width(page, w);
    await fits(page);
  }
  await audit(page);

  // Käthe with her account on a phone: she sees the council and enters her own leave.
  const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 390, height: 900 } });
  expect((await context.request.post('/api/v1/auth/accept-invite', { data: { token: link.split('#')[1], password: PASSWORD } })).ok()).toBe(true);
  const phone = await context.newPage();
  await phone.goto('/app/gremium');
  await phone.getByRole('button', { name: 'Abwesenheit eintragen' }).click();
  await phone.getByLabel('Letzter Tag').fill(addDays(today, 6));
  await expect(phone.getByRole('dialog').getByRole('radio')).toHaveCount(2);
  await phone.getByText('Urlaub', { exact: true }).click();
  await phone.getByRole('button', { name: 'Eintragen', exact: true }).click();
  await expect(row(phone, 'Abwesenheiten', 'Käthe Probe')).toContainText(german(addDays(today, 6)));
  await fits(phone);
  await context.close();
});

test('Bodo leaves, the app names Gerd and why, and he moves up the day after', async ({ page }) => {
  await signIn(page);
  await width(page, 390);
  await page.goto('/app/gremium');
  await page.getByRole('button', { name: 'Bodo Probe' }).click();
  await page.getByRole('button', { name: 'Mandat beenden' }).click();
  await page.getByRole('dialog').getByLabel('Letzter Tag').fill(today);
  await page.getByRole('dialog').getByLabel('Grund', { exact: true }).fill('Verlässt den Betrieb');
  await page.getByRole('dialog').getByRole('button', { name: 'Mandat beenden' }).click();
  const sheet = page.getByRole('dialog', { name: 'Wer rückt nach?' });
  await expect(sheet.getByText('Gerd Probe ist an der Reihe.')).toBeVisible();
  await expect(sheet.getByText('Nächster freier Platz auf derselben Liste')).toBeVisible();
  await expect(sheet.getByLabel('Ab', { exact: true })).toHaveValue(addDays(today, 1));
  await fits(page);
  await sheet.getByRole('button', { name: 'Nachrücken lassen' }).click();
  await expect(sheet).toBeHidden();
  await expect(row(page, 'Mitglieder', 'Bodo Probe')).toContainText(`bis ${german(today)}`);
  await expect(row(page, 'Mitglieder', 'Gerd Probe')).toContainText(`ab ${german(addDays(today, 1))}`);

  // Lena leaves too: with Emil the women would lose a minimum seat, so the council decides by itself.
  await page.getByRole('button', { name: 'Lena Probe' }).click();
  await page.getByRole('button', { name: 'Mandat beenden' }).click();
  await page.getByRole('dialog').getByLabel('Grund', { exact: true }).fill('Amt niedergelegt');
  await page.getByRole('dialog').getByRole('button', { name: 'Mandat beenden' }).click();
  await expect(sheet.getByText('Das entscheidet Ihr selbst.')).toBeVisible();
  await expect(sheet.getByText('weniger als seine Mindestsitze')).toBeVisible();
  await expect(sheet.getByLabel('Begründung')).toHaveValue('');
  await sheet.getByRole('button', { name: 'Später entscheiden' }).click();
  await expect(sheet).toBeHidden();
});

test('the last chair stays, and the next term waits until it is started', async ({ page }) => {
  await signIn(page);
  await width(page, 1280);
  await page.goto('/app/gremium/amtszeit');
  await page.getByRole('button', { name: 'Nächste Amtszeit vorbereiten' }).click();
  await page.getByLabel('Geschlecht in der Minderheit').selectOption('f');
  await page.getByLabel('Mindestsitze für dieses Geschlecht').fill('2');
  await page.getByRole('button', { name: 'Nächste Amtszeit vorbereiten' }).click();
  await expect(page.getByText('Noch niemand eingetragen.')).toBeVisible();
  await page.getByRole('button', { name: 'Person eintragen' }).click();
  await page.getByLabel('Wer', { exact: true }).selectOption({ label: 'Erika Mustermann' });
  await page.getByRole('dialog').getByRole('button', { name: 'Eintragen' }).click();
  await expect(page.getByText('Erika Mustermann ist eingetragen.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Amtszeit beginnen lassen' }).click();
  await page.getByRole('form', { name: 'Amtszeit beginnen lassen' }).getByRole('button', { name: 'Amtszeit beginnen lassen' }).click();
  // Without a chair for the new term nobody could manage it.
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Vorsitz').selectOption({ label: 'Erika Mustermann, Zugang aktiv' });
  for (const w of [390, 1280]) {
    await width(page, w);
    await fits(page);
  }
  await audit(page);
});
