import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { addDays } from '../src/shared/dates.ts';
import { hashPassword } from '../src/server/auth/password.ts';
import { freeSeats, PASSWORD, signIn, stepUp, withDb } from './helpers.ts';

// Axe also runs over the list in 20-a11y.spec.ts; the page of one meeting is looked at here.
const S = process.env.SHOTS;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date());
const heldOn = addDays(today, 7);

/** Line 4 of the worked example: Hanno will be on leave, Paul is affected by the case, Emil and Frieda are next on list A. */
const seed = () => withDb(async (db, organization_id) => {
  const term = await db.selectFrom('council_term').select('id').where('active', '=', true).executeTakeFirstOrThrow();
  // The app proposes somebody only when it knows how the council was elected and that no seats are reserved.
  await db.updateTable('council_term').set({ election: 'lists', minority_gender: 'f', minority_min: 0 }).where('id', '=', term.id).execute();
  const mandates: { id: string; name: string; kind: string; listPlace: number }[] = [];
  for (const [first, last, kind, list_place] of [['Hanno', 'Probe', 'member', 3], ['Paul', 'Muster', 'member', 4], ['Emil', 'Ersatz', 'substitute', 5], ['Frieda', 'Folgt', 'substitute', 6]] as const) {
    const email = `${first.toLowerCase()}-sitzung@example.org`;
    const person = await db.insertInto('person').values({ organization_id, first_name: first, last_name: last }).returning('id').executeTakeFirstOrThrow();
    const user = await db.insertInto('app_user').values({ organization_id, email, name: `${first} ${last}`, password_hash: await hashPassword(PASSWORD) }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('person_account').values({ organization_id, person_id: person.id, user_id: user.id }).execute();
    const m = await db.insertInto('mandate').values({ organization_id, term_id: term.id, person_id: person.id, kind, list_label: 'A', list_place, starts_on: '2026-05-01' }).returning('id').executeTakeFirstOrThrow();
    mandates.push({ id: m.id, name: `${first} ${last}`, kind, listPlace: list_place });
  }
  return mandates;
});
/** Puts a case that affects Paul on the agenda, as "Auf die Tagesordnung" on the page of a case does. */
const addCase = (meetingId: string, paul: string) => withDb(async (db, organization_id) => {
  const person = await db.insertInto('person').values({ organization_id, first_name: 'Erna', last_name: 'Beispielfrau' }).returning('id').executeTakeFirstOrThrow();
  const year = Number(today.slice(0, 4));
  const c = await db.insertInto('council_case').values({ organization_id, case_year: year, case_no: 932, kind: 'transfer', person_id: person.id, received_on: today, received_by: 'chair', documents: 'complete', affected_mandate_id: paul }).returning('id').executeTakeFirstOrThrow();
  await db.insertInto('agenda_item').values({ organization_id, meeting_id: meetingId, position: 2, title: `Personelle Maßnahme ${year}/932, § 99 BetrVG`, goal: 'resolution', case_id: c.id }).execute();
});

async function look(page: Page, name: string) {
  for (const width of [390, 768, 1280]) for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width}`).toBe(true);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect.soft(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`), `${name} ${width} ${colorScheme}`).toEqual([]);
    if (S) await page.screenshot({ path: `${S}/${name}-${width}-${colorScheme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

test.afterAll(freeSeats);

test('meetings: plan, name the gaps, stand-ins, invite, supplement, cancel and copy', async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(10_000);
  await signIn(page);
  await stepUp(page);
  const mandates = await seed();
  await page.goto('/app/sitzungen');
  await expect(page.getByRole('button', { name: 'Sitzung planen' })).toBeVisible();
  await look(page, 'list-empty');
  await page.getByRole('button', { name: 'Sitzung planen' }).click();
  await page.getByLabel('Tag', { exact: true }).fill(heldOn);
  await page.getByLabel('Beginn').fill('13:00');
  await page.getByLabel('Ort', { exact: true }).fill('Raum B2');
  await look(page, 'new');
  await page.getByRole('button', { name: 'Sitzung anlegen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sitzung am' })).toBeVisible();
  const meetingId = page.url().split('/').pop()!;

  await page.getByRole('button', { name: 'Punkt hinzufügen' }).click();
  await page.getByLabel('Titel').fill('Gespräch mit Herrn Muster');
  await expect(page.getByText('Das sieht nach einem Namen aus.')).toBeVisible();
  await page.getByLabel('Titel').fill('Geschäftsordnung');
  await expect(page.getByText('Das sieht nach einem Namen aus.')).toHaveCount(0);
  await page.getByLabel('Worüber beschließt Ihr?').selectOption({ label: 'Geschäftsordnung' });
  await expect(page.getByText('Nötig ist die Mehrheit aller Mitglieder')).toBeVisible();
  await look(page, 'item-form');
  await page.getByRole('button', { name: 'Punkt speichern' }).click();
  await expect(page.getByText('Beschluss · Mehrheit aller Mitglieder')).toBeVisible();

  await addCase(meetingId, mandates[1]!.id);
  await page.reload();
  const agenda = page.getByRole('region', { name: 'Tagesordnung' }), people = page.getByRole('region', { name: 'Wer kommt' }), invitation = page.getByRole('region', { name: 'Einladung' });
  await expect(agenda.getByRole('heading', { level: 3 })).toHaveCount(2);
  const row = (name: string): Locator => people.getByRole('listitem').filter({ hasText: name }).first();
  // Hanno is on leave: Emil for the whole meeting. Paul is affected by item 2: Frieda for this item only.
  await expect(row('Hanno Probe').getByRole('button', { name: 'Ersatz laden' })).toHaveCount(0);
  await row('Hanno Probe').getByRole('button', { name: 'Antwort eintragen' }).click();
  await page.getByLabel('Kommt nicht: Urlaub').check();
  await page.getByRole('button', { name: 'Antwort speichern' }).click();
  await row('Hanno Probe').getByRole('button', { name: 'Ersatz laden' }).click();
  await expect(people.getByText('An der Reihe ist Emil Ersatz, als Nächstes auf derselben Liste.')).toBeVisible();
  await page.getByRole('button', { name: 'Emil Ersatz laden' }).click();
  await expect(people.getByText('Ersatz für die ganze Sitzung.')).toBeVisible();
  await row('Paul Muster').getByRole('button', { name: 'Ersatz für TOP 2 laden' }).click();
  await expect(people.getByText('An der Reihe ist Frieda Folgt, als Nächstes auf derselben Liste.')).toBeVisible();
  await expect(people.getByText('Emil Ersatz: vertritt schon jemanden')).toBeVisible();
  // The same person by hand, as a council does that knows better than the list.
  await page.getByRole('button', { name: 'Jemand anderen wählen' }).click();
  await page.getByLabel('Ersatzmitglied').selectOption({ label: 'Frieda Folgt, A 6' });
  await page.getByLabel('Warum diese Person?').fill('Nächster freier Platz auf Liste A');
  await page.getByRole('button', { name: 'Diese Person laden' }).click();
  await expect(people.getByText('Ersatz nur für TOP 2.')).toBeVisible();
  await look(page, 'meeting-planned');

  // Gaps are named and do not stop the invitation.
  await expect(invitation.getByText('brauchen einen Blick')).toBeVisible();
  await invitation.getByRole('button', { name: /^Mit \d+ Lücken verschicken$|^Mit einer Lücke verschicken$/ }).click();
  await expect(invitation.getByText('Einladung verschickt')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tag, Zeit oder Ort ändern' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Punkt hinzufügen' }).click();
  await page.getByLabel('Titel').fill('Pausenraum');
  await page.getByLabel('Ziel').selectOption({ label: 'Beratung' });
  await page.getByRole('button', { name: 'Punkt speichern' }).click();
  await expect(agenda.getByText('Noch nicht angekündigt')).toBeVisible();
  await invitation.getByRole('button', { name: 'Nachtrag verschicken' }).click();
  await expect(invitation.getByText('Nachtrag verschickt')).toBeVisible();
  await expect(agenda.getByText('Noch nicht angekündigt')).toHaveCount(0);

  await page.getByRole('button', { name: 'Antworten' }).click();
  await page.getByLabel('Kommt', { exact: true }).check();
  await page.getByRole('button', { name: 'Antwort speichern' }).click();
  await expect(page.getByText('Du kommst.')).toBeVisible();
  await agenda.getByRole('button', { name: 'Vorschlag und Unterlagen TOP 3' }).click();
  await agenda.getByRole('button', { name: 'Unterlage hochladen' }).click();
  await page.getByLabel('Datei').setInputFiles({ name: 'pausenraum.txt', mimeType: 'text/plain', buffer: Buffer.from('Skizze') });
  await page.getByRole('button', { name: 'Datei hochladen' }).click();
  await expect(agenda.getByRole('link', { name: 'pausenraum.txt' })).toBeVisible();
  await look(page, 'meeting-invited');

  await page.goto('/app/');
  await expect(page.getByRole('region', { name: 'Nächste Sitzung' }).getByRole('link')).toBeVisible();
  await look(page, 'overview');

  // Frieda sees her item and who comes, but not why Hanno does not.
  const context = await browser.newContext({ locale: 'de-DE' });
  expect((await context.request.post('/api/v1/auth/login', { data: { email: 'frieda-sitzung@example.org', password: PASSWORD } })).ok()).toBe(true);
  const frieda = await context.newPage();
  await frieda.goto('/app/sitzungen');
  await frieda.getByRole('main').getByRole('link').first().click();
  await expect(frieda.getByText('Du vertrittst Paul Muster.')).toBeVisible();
  await expect(frieda.getByRole('region', { name: 'Tagesordnung' }).getByRole('heading', { level: 3 })).toHaveCount(1);
  await expect(frieda.getByText('Urlaub')).toHaveCount(0);
  await look(frieda, 'stand-in');
  await context.close();

  await page.goto(`/app/sitzungen/${meetingId}`);
  await page.getByRole('button', { name: 'Sitzung absagen' }).click();
  await page.getByLabel('Grund der Absage').fill('Der Raum ist belegt.');
  await page.getByLabel('Gleich einen neuen Termin anlegen').check();
  await page.getByLabel('Tag', { exact: true }).fill(addDays(heldOn, 1));
  await look(page, 'cancel');
  await page.getByRole('button', { name: 'Absage verschicken' }).click();
  await expect(page).not.toHaveURL(new RegExp(meetingId));
  await expect(agenda.getByRole('heading', { level: 3 })).toHaveCount(3);
  await page.goto('/app/sitzungen');
  await expect(page.getByText('Abgesagt')).toBeVisible();
  await look(page, 'list');
});
