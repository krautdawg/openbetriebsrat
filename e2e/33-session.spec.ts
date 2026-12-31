import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { encrypt } from '../src/server/crypto.ts';
import { orgToday } from '../src/server/tenant.ts';
import { addDays, formatDate } from '../src/shared/dates.ts';
import { freeSeats, signIn, stepUp, withDb } from './helpers.ts';

// Lines 5, 7 and 8 of the worked example (design section 8), at 1280 and at 390 px; axe runs over every page in 20-a11y.spec.ts.
const OTHERS = ['Axel', 'Bodo', 'Hanno', 'Käthe', 'Lena', 'Paul'];
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.screenshot({ path: `${process.env.SHOTS}/${name}-${theme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  if (!name.startsWith('1280')) return;
  await page.setViewportSize({ width: 768, height: 900 });
  await page.screenshot({ path: `${process.env.SHOTS}/${name.replace('1280', '768')}-light.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url()).toBe(true);
const axe = async (page: Page) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
};

/** A meeting today with the chair and six members. Item 1 is a case whose last day is near, item 3 was not announced. */
const meeting = (remote = false) => withDb(async (db, organization_id) => {
  const org = { organization_id }, today = await orgToday(db, organization_id);
  const term = await db.selectFrom('council_term').select('id').where('active', '=', true).executeTakeFirstOrThrow();
  const mandates = [(await db.selectFrom('council_office').select('mandate_id').where('office', '=', 'chair').executeTakeFirstOrThrow()).mandate_id];
  for (const first_name of OTHERS) {
    const known = await db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').select('m.id').where('p.last_name', '=', 'Sitzungsprobe').where('p.first_name', '=', first_name).executeTakeFirst();
    const person = known ? null : await db.insertInto('person').values({ ...org, first_name, last_name: 'Sitzungsprobe' }).returning('id').executeTakeFirstOrThrow();
    mandates.push(known?.id ?? (await db.insertInto('mandate').values({ ...org, term_id: term.id, person_id: person!.id, kind: 'member', starts_on: '2026-05-01' }).returning('id').executeTakeFirstOrThrow()).id);
  }
  const { n } = await db.selectFrom('council_case').select((eb) => eb.fn.count<number>('id').as('n')).executeTakeFirstOrThrow();
  const caseId = (await db.insertInto('council_case').values({ ...org, case_year: 2020, case_no: 900 + Number(n), kind: 'hiring', received_on: addDays(today, -5), received_by: 'chair', documents: 'complete' }).returning('id').executeTakeFirstOrThrow()).id;
  const g = (await db.insertInto('meeting').values({ ...org, term_id: term.id, held_on: today, starts_at: '13:00', place: 'Raum B2', remote_allowed: remote, remote_until: remote ? today : null }).returning('id').executeTakeFirstOrThrow()).id;
  const item = (position: number, title: string, more: object = {}) => db.insertInto('agenda_item').values({ ...org, meeting_id: g, position, title, goal: 'resolution', ...more }).execute();
  await item(1, 'Einstellung, Vorgang 31', { case_id: caseId, announced_at: new Date(), proposal_encrypted: encrypt('Der Betriebsrat verweigert die Zustimmung zur Einstellung im Vorgang 31. Gründe: Anlage 1.') });
  await item(2, 'Pausenraum im Versand', { announced_at: new Date(), proposal_encrypted: encrypt('Der Betriebsrat fordert einen Pausenraum im Versand.') });
  await db.insertInto('participant').values(mandates.map((mandate_id) => ({ ...org, meeting_id: g, mandate_id, role: 'member' as const, invited_at: new Date(), channel: 'email' as const }))).execute();
  await db.updateTable('meeting').set({ invited_at: new Date() }).where('id', '=', g).execute();
  await item(3, 'Sommerfest');
  return { id: g, today };
});
const count = async (page: Page, yes: number, no: number, abstained: number) => {
  for (const [label, n] of [['Ja', yes], ['Nein', no], ['Enthaltung', abstained]] as const) await page.getByLabel(label, { exact: true }).fill(String(n));
};
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const record = (page: Page) => button(page, 'Beschluss festhalten').click();
const agenda = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Ablauf' }).getByRole('button', { name }).click();

test.afterAll(freeSeats);

test('session: attendance, votes, a late item, suspension, minutes on paper, then closed', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  await stepUp(page);
  const m = await meeting();
  await page.goto(`/app/sitzungen/${m.id}/protokoll`);
  await shot(page, '1280-0-start');
  await button(page, 'Sitzung eröffnen').click();
  await expect(page.getByRole('heading', { name: 'Anwesenheit' })).toBeVisible();
  await button(page, 'Alle ohne Absage sind im Raum').click();
  await shot(page, '1280-1-anwesenheit');
  await axe(page);
  await button(page, 'Anwesenheit speichern').click();

  // Line 5: 5:1:1 of seven is adopted, 3:3:1 is rejected.
  await expect(page.getByText('7 von 9 stimmen ab.')).toBeVisible();
  await count(page, 5, 1, 0);
  await expect(page.locator('.ergebnis')).toContainText('Eine Stimme fehlt noch');
  await expect(button(page, 'Beschluss festhalten')).toBeDisabled();
  await button(page, 'Enthaltung: eine mehr').click();
  await expect(page.locator('.ergebnis')).toContainText('Angenommen: 5 von 7');
  await shot(page, '1280-2-abstimmung');
  await axe(page);
  await record(page);
  await expect(page.locator('.jetzt .beschluss')).toContainText('Angenommen. 5 Ja, 1 Nein, 1 Enthaltung');
  await button(page, 'Zum nächsten Punkt').click();
  await count(page, 3, 3, 1);
  await expect(page.locator('.ergebnis')).toContainText('Abgelehnt: 3 von 7');
  await record(page);
  await expect(page.locator('.jetzt .beschluss')).toContainText('Abgelehnt.');

  // Axel leaves after item 2; the item nobody announced needs all six.
  await agenda(page, /Anwesenheit/);
  await button(page, 'Axel Sitzungsprobe: nur zeitweise?').click();
  await page.getByLabel('Axel Sitzungsprobe: bis').selectOption({ label: 'bis TOP 2' });
  await button(page, 'Anwesenheit speichern').click();
  await expect(page.getByText('6 von 9 stimmen ab.')).toBeVisible();
  await page.getByLabel('Dafür', { exact: true }).fill('5');
  await expect(page.locator('.ergebnis')).toContainText('5 von 6 dafür: kein Beschluss möglich');
  await shot(page, '1280-3-zulassung');
  await button(page, 'Ergebnis eintragen').click();
  await expect(page.getByText('Eingetragen: 5 von 6 dafür')).toBeVisible();
  await expect(button(page, 'Beschluss festhalten')).toHaveCount(0);
  await page.getByLabel('Dafür', { exact: true }).fill('6');
  await button(page, 'Ergebnis eintragen').click();
  await page.getByLabel('Wortlaut').fill('Das Sommerfest findet im Juli statt.');
  await count(page, 3, 2, 1);
  await record(page);
  await expect(page.locator('.jetzt .beschluss')).toContainText('Abgelehnt. 3 Ja, 2 Nein, 1 Enthaltung bei 6');

  // Line 8: the resolution rests, and the day of the case stands beside it.
  await agenda(page, /Einstellung/);
  await button(page, 'Aussetzung eintragen').click();
  await page.getByRole('radio', { name: 'Schwerbehindertenvertretung' }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Aussetzung eintragen' }).click();
  const rest = page.locator('.ruht');
  await expect(rest).toContainText(formatDate(addDays(m.today, 7)));
  await expect(rest).toContainText('Letzter Tag für Eure Antwort');
  await expect(rest).toContainText('Die Aussetzung verlängert sie nicht.');
  await shot(page, '1280-4-ausgesetzt');

  // Line 7: print, a change makes the print outdated, print again, note the signatures, closed.
  await agenda(page, /Niederschrift/);
  await expect(page.getByText('Die Uhrzeit des Endes')).toBeVisible();
  await page.getByLabel('Ende', { exact: true }).fill('14:05');
  await button(page, 'Angaben speichern').click();
  await expect(page.getByText('Alle Angaben sind eingetragen.')).toBeVisible();
  const print = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()]);
    expect(file.suggestedFilename()).toMatch(/^Niederschrift-.*\.pdf$/);
    if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/niederschrift.pdf`);
  };
  await expect(page.getByRole('heading', { name: 'Unterschriften vermerken' })).toHaveCount(0);
  await print('Niederschrift drucken (PDF)');
  await expect(page.getByRole('heading', { name: 'Unterschriften vermerken' })).toBeVisible();
  await page.getByLabel(/Allgemeines/).fill('Die Schwerbehindertenvertretung war eingeladen.');
  await button(page, 'Angaben speichern').click();
  await expect(page.getByText('Seit diesem Ausdruck hat sich etwas geändert.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Unterschriften vermerken' })).toHaveCount(0);
  await print('Noch einmal drucken (PDF)');
  await page.getByLabel('Weiteres Mitglied').selectOption({ label: 'Lena Sitzungsprobe' });
  await page.getByLabel('Wo liegt das Original?').fill('Ordner Sitzungen');
  await shot(page, '1280-5-niederschrift');
  await axe(page);
  await button(page, 'Unterschriften vermerken und abschließen').click();
  await expect(page.getByText('Diese Niederschrift ist abgeschlossen.')).toBeVisible();
  await expect(button(page, 'Berichtigen')).toHaveCount(0);

  await button(page, 'Einwendung oder Nachtrag anhängen').click();
  await page.getByRole('radio', { name: /^Einwendung/ }).check();
  await page.getByLabel('Von wem?').fill('Bodo Sitzungsprobe');
  await page.getByLabel('Text', { exact: true }).fill('Bei TOP 2 habe ich mit Ja gestimmt.');
  await button(page, 'Anhängen').click();
  await expect(page.getByText('Bei TOP 2 habe ich mit Ja gestimmt.')).toBeVisible();
  await page.getByLabel(/Scan ablegen/).setInputFiles({ name: 'original.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 Scan') });
  await expect(page.getByRole('link', { name: 'original.pdf' })).toBeVisible();
  await shot(page, '1280-6-abgeschlossen');
  await axe(page);

  await page.goto('/app/beschluesse');
  await page.getByLabel('Thema oder Nummer').fill('Sommerfest');
  await button(page, 'Suchen').click();
  await expect(page.locator('.beschluesse > li')).toHaveCount(1);
  await page.getByLabel('Thema oder Nummer').fill('');
  await button(page, 'Suchen').click();
  await expect(page.locator('.beschluesse')).toContainText('Ausgesetzt am');
  await shot(page, '1280-7-beschluesse');
  await fits(page);
});

test('legal review: an earlier second vote needs the consent of the body, and nobody votes on their own case', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page);
  await stepUp(page);
  const m = await meeting();
  const { firstId } = await withDb(async (db, organization_id) => {
    const today = await orgToday(db, organization_id);
    const items = await db.selectFrom('agenda_item').select(['id', 'position', 'case_id']).where('meeting_id', '=', m.id).orderBy('position').execute();
    await db.updateTable('council_case')
      // Extended beyond the week of the suspension, so its period gives no reason to vote earlier.
      .set({ received_on: today, extended_to: addDays(today, 10), extended_on: today, extension_note: 'E-Mail' }).where('id', '=', items[0]!.case_id!).execute();
    await db.updateTable('minutes').set({ begun_at: '13:00' }).where('meeting_id', '=', m.id).execute();
    await db.insertInto('minutes').values({ organization_id, meeting_id: m.id }).onConflict((c) => c.doNothing()).execute();
    await db.updateTable('participant').set({ present: true, mode: 'room' }).where('meeting_id', '=', m.id).execute();
    const r = await db.insertInto('resolution').values({ organization_id, meeting_id: m.id, item_id: items[0]!.id, resolution_year: 2020, resolution_no: 990, wording_encrypted: encrypt('Der Betriebsrat verweigert die Zustimmung.'), votes_yes: 5, votes_no: 1, votes_abstained: 1 }).returning('id').executeTakeFirstOrThrow();
    await db.updateTable('resolution').set({ suspended_by: 'sbv', suspended_on: today }).where('id', '=', r.id).execute();
    // The same case again in this meeting, and one about Paul himself.
    const paul = await db.selectFrom('person').select('id').where('last_name', '=', 'Sitzungsprobe').where('first_name', '=', 'Paul').executeTakeFirstOrThrow();
    const own = await db.insertInto('council_case').values({ organization_id, case_year: 2020, case_no: 989, kind: 'regrading', person_id: paul.id, received_on: today, received_by: 'chair', documents: 'complete' }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('agenda_item').values([
      { organization_id, meeting_id: m.id, position: 4, title: 'Erneut Vorgang 31', goal: 'resolution', case_id: items[0]!.case_id, announced_at: new Date() },
      { organization_id, meeting_id: m.id, position: 5, title: 'Umgruppierung', goal: 'resolution', case_id: own.id, announced_at: new Date() },
    ]).execute();
    return { firstId: r.id };
  });
  await page.goto(`/app/sitzungen/${m.id}/protokoll`);
  await agenda(page, /Erneut Vorgang 31/);
  await page.getByLabel('Stimmt Ihr nach einer Aussetzung neu ab?').selectOption(firstId);
  await page.getByLabel('Wortlaut').fill('Der Betriebsrat stimmt zu.');
  await count(page, 6, 1, 0);
  await expect(button(page, 'Beschluss festhalten')).toBeDisabled();
  const both = async (name: string) => { for (const width of [390, 1280]) { await page.setViewportSize({ width, height: 900 }); await fits(page); await shot(page, `${width}-${name}`); } };
  await both('legal-again');
  await axe(page);
  await page.getByRole('checkbox', { name: /ist mit der früheren Abstimmung einverstanden/ }).check();
  await record(page);
  await expect(page.locator('.jetzt .beschluss')).toContainText('mit Einverständnis der Vertretung');
  await agenda(page, /Umgruppierung/);
  await page.getByText('Ist jemand selbst betroffen?').click();
  await expect(page.getByText(/Dieser Vorgang betrifft Paul Sitzungsprobe selbst/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Paul Sitzungsprobe' })).toBeDisabled();
  await expect(page.getByLabel(/^Warum darf Paul/)).toHaveCount(0);
  await both('legal-own-case');
});

test('session: the same on a phone, with somebody who takes part by video', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await stepUp(page);
  const m = await meeting(true);
  await page.goto(`/app/sitzungen/${m.id}/protokoll`);
  await button(page, 'Sitzung eröffnen').click();
  await button(page, 'Alle ohne Absage sind im Raum').click();
  const chair = page.locator('.anwesend tbody tr').first();
  await chair.getByLabel('zugeschaltet').check();
  await fits(page);
  await shot(page, '390-1-anwesenheit');
  await button(page, 'Anwesenheit speichern').click();
  await expect(page.getByRole('heading', { name: 'Bestätige Deine Teilnahme' })).toBeVisible();
  await shot(page, '390-2-bestaetigen');
  await button(page, 'Teilnahme bestätigen').click();
  await expect(page.getByRole('heading', { name: 'Bestätige Deine Teilnahme' })).toHaveCount(0);

  for (let n = 0; n < 4; n++) await button(page, 'Ja: eine mehr').click();
  await page.getByLabel('Nein', { exact: true }).fill('3');
  await expect(page.locator('.ergebnis')).toContainText('Angenommen: 4 von 7');
  await fits(page);
  await shot(page, '390-3-abstimmung');
  await axe(page);
  // The connection drops while people are still in the room: the numbers stay.
  await page.route('**/resolutions', (r) => r.abort());
  await record(page);
  await expect(page.getByRole('alert')).toContainText('Schreib die Zahlen und den Wortlaut auf Papier');
  await expect(page.getByLabel('Ja', { exact: true })).toHaveValue('4');
  await page.unroute('**/resolutions');
  await record(page);
  await expect(page.locator('.jetzt .beschluss')).toContainText('Angenommen.');
  await shot(page, '390-4-beschluss');
  await agenda(page, /Niederschrift/);
  await fits(page);
  await shot(page, '390-5-niederschrift');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Niederschrift drucken (PDF)').click()]);
  if (process.env.SHOTS) await file.saveAs(`${process.env.SHOTS}/niederschrift-zugeschaltet.pdf`);
  await page.goto('/app/beschluesse');
  await expect(page.locator('.beschluesse > li').first()).toBeVisible();
  await fits(page);
  await shot(page, '390-6-beschluesse');
});
