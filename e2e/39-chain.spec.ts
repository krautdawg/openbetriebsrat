import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { sql } from 'kysely';
import { freeSeats, signIn, stepUp, withDb } from './helpers.ts';

/**
 * The acceptance of the product (design section 8, last line): somebody reads in the deadline list on Monday 22 March 2027,
 * names the requests of today and those to clear up, puts F1 on an extra meeting, records 5 : 1 : 1, prints minutes and
 * letter and enters the arrival. F1 is done only at the last step. Everything goes through the pages.
 */
let clock = '';
const added: string[] = [];
const emptied = ['attachment', 'case_reply', 'resolution', 'agenda_item', 'minutes', 'participant', 'meeting', 'council_case', 'import_run'] as const;
const clear = () => withDb((db) => db.transaction().execute(async (tx) => {
  await sql`set local session_replication_role = replica`.execute(tx);
  for (const t of emptied) await tx.deleteFrom(t).execute();
  if (added.length) await tx.deleteFrom('mandate').where('id', 'in', added).execute();
  await sql`delete from number_sequence where kind in ('case', 'resolution')`.execute(tx);
}));

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await page.close();
  await clear();
  await withDb(async (db, organization_id) => {
    clock = (await sql<{ def: string }>`select pg_get_functiondef('br_today'::regproc) as def`.execute(db)).rows[0]!.def;
    await sql.raw(`create or replace function br_today(org uuid) returns date language sql stable as $$ select date '2027-03-22' from organization where id = org $$`).execute(db);
    // Seven people with a vote; the specs before this one may have left some.
    const term = await db.selectFrom('council_term').select('id').where('active', '=', true).executeTakeFirstOrThrow();
    const there = await db.selectFrom('mandate').select('id').where('kind', '=', 'member').where('ends_on', 'is', null).execute();
    for (let n = there.length; n < 7; n++) {
      const person = await db.insertInto('person').values({ organization_id, first_name: `Kette${n}`, last_name: 'Probemitglied' }).returning('id').executeTakeFirstOrThrow();
      added.push((await db.insertInto('mandate').values({ organization_id, term_id: term.id, person_id: person.id, kind: 'member', starts_on: '2027-03-01' }).returning('id').executeTakeFirstOrThrow()).id);
    }
  });
});
test.afterAll(async () => {
  await freeSeats();
  await clear();
  if (clock) await withDb((db) => sql.raw(clock).execute(db));
});

test('from the Excel list to the arrival at the employer: F1 is done only at the last step', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  await signIn(page);
  await stepUp(page);
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const pdf = async (name: string) => {
    const r = await page.request.get((await page.getByRole('link', { name }).first().getAttribute('href'))!);
    expect([r.status(), r.headers()['content-type']]).toEqual([200, 'application/pdf']);
  };

  // The list, with the three answers it does not hold.
  await page.goto('/app/anfragen');
  await page.getByRole('link', { name: 'Liste einlesen' }).click();
  await page.getByText('Anfragen und Fristen', { exact: true }).click();
  await page.getByLabel('Datei', { exact: true }).setInputFiles({ name: 'fristen.csv', mimeType: 'text/csv', buffer: readFileSync('tests/br/samples/excel-fristenliste.csv') });
  await button('Liste prüfen').click();
  await page.getByLabel('Wer hat die Anfragen angenommen, bei denen es nicht in der Liste steht?').selectOption({ label: 'Der Vorsitz' });
  for (const row of ['Zeile 8, Einstellung', 'Zeile 11, Versetzung']) await page.getByLabel(`${row}: Was habt Ihr geantwortet?`).selectOption({ label: 'Zustimmung verweigert' });
  await button('Liste übernehmen').click();
  await expect(page.locator('.alert-ok')).toContainText('10 neue Einträge');

  // What needs an answer today, and what has to be cleared up first.
  await page.goto('/app/anfragen');
  const group = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('listitem');
  const numbers = async (name: string) => (await group(name).locator('.nr').allTextContents()).map((t) => Number(/2027\/(\d+)/.exec(t)![1]));
  await expect(group('Klären')).toHaveCount(3);
  expect([await numbers('Klären'), await numbers('Heute')]).toEqual([[6, 8, 10], [4, 9, 1]]);
  const f1 = (name: string) => group(name).filter({ hasText: '2027/001' });

  // F1 on an extra meeting today.
  await f1('Heute').getByRole('link', { name: /^Auf die Tagesordnung/ }).click();
  await expect(page.getByRole('heading', { name: 'Ohne Beschluss gibt es keine Antwort' })).toBeVisible();
  const caseUrl = page.url().split(/[?#]/)[0]!;
  await page.getByLabel('Tag', { exact: true }).fill('2027-03-22');
  await page.getByLabel('Beginn').fill('13:00');
  await page.getByLabel('Ort', { exact: true }).fill('Betriebsratsbüro');
  await button('Auf die Tagesordnung setzen').click();
  await expect(page.getByRole('heading', { name: 'Jetzt braucht es Euren Beschluss' })).toBeVisible();

  // Nobody can vote on what was not announced, so the invitation comes first.
  await page.goto('/app/sitzungen');
  await page.getByRole('main').getByRole('link', { name: /22\.03\.2027|22\. März/ }).first().click();
  const invitation = page.getByRole('region', { name: 'Einladung' });
  await invitation.getByRole('button', { name: /verschicken$/ }).click();
  await expect(invitation.getByText('Einladung verschickt')).toBeVisible();

  // The vote.
  await page.goto(caseUrl);
  await page.getByRole('link', { name: 'Zum Protokoll' }).click();
  await button('Sitzung eröffnen').click();
  await button('Alle ohne Absage sind im Raum').click();
  await button('Anwesenheit speichern').click();
  await expect(page.getByText(/^7 von \d stimmen ab\.$/)).toBeVisible();
  await page.getByLabel('Wortlaut').fill('Der Betriebsrat verweigert die Zustimmung zum Vorgang 2027/001. Gründe: Anlage 1.');
  for (const [label, n] of [['Ja', '5'], ['Nein', '1'], ['Enthaltung', '1']] as const) await page.getByLabel(label, { exact: true }).fill(n);
  await button('Beschluss festhalten').click();
  await expect(page.locator('.jetzt .beschluss')).toContainText('Angenommen. 5 Ja, 1 Nein, 1 Enthaltung');

  // The minutes on paper.
  await page.getByRole('navigation', { name: 'Ablauf' }).getByRole('button', { name: /Niederschrift/ }).click();
  await page.getByLabel('Ende', { exact: true }).fill('13:40');
  await button('Angaben speichern').click();
  await expect(page.getByText('Alle Angaben sind eingetragen.')).toBeVisible();
  const [paper] = await Promise.all([page.waitForEvent('download'), button('Niederschrift drucken (PDF)').click()]);
  expect(paper.suggestedFilename()).toMatch(/^Niederschrift-.*\.pdf$/);

  // The letter. Decided and written is not answered.
  await page.goto(caseUrl);
  await page.getByText('Zustimmung verweigern', { exact: true }).click();
  await page.getByText('eine nach § 93 erforderliche Ausschreibung').click();
  await page.getByRole('textbox', { name: /^Begründung/ }).fill('Die Stelle war im Betrieb nicht ausgeschrieben.');
  await button('Brief anlegen').click();
  await expect(page.getByRole('heading', { name: 'Brief übergeben und Zugang eintragen' })).toBeVisible();
  await pdf('Brief öffnen (PDF)');
  await page.goto('/app/anfragen');
  await expect(f1('Heute')).toHaveCount(1);
  await expect(f1('Heute').getByRole('img', { name: /^Ohne Antwort: Ja/ })).toBeVisible();

  // The last step.
  await f1('Heute').getByRole('link', { name: /^Zugang eintragen/ }).click();
  await page.getByLabel('Uhrzeit (wenn bekannt)').fill('15:40');
  await page.getByLabel('Wer hat sie beim Arbeitgeber angenommen?').fill('Personalabteilung');
  await button('Zugang eintragen').first().click();
  await expect(page.getByRole('img', { name: 'Eure Antwort: Nein' })).toBeVisible();
  await page.goto('/app/anfragen');
  await expect(f1('Beantwortet')).toHaveCount(1);
  await expect(f1('Heute')).toHaveCount(0);
});
