import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { sql } from 'kysely';
import { encrypt } from '../src/server/crypto.ts';
import type { CaseDetail } from '../src/shared/br/cases.ts';
import { signIn, withDb } from './helpers.ts';

/** Requests of the employer on Monday 22 March 2027: lines 1, 6 and 11 of the worked example (design section 8). */
const SHOTS = process.env.SHOTS;
let clock = '', meetingId = '', importId = '';
const mandates: string[] = [];

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page);
  await page.close();
  await withDb(async (db, organization_id) => {
    clock = (await sql<{ def: string }>`select pg_get_functiondef('br_today'::regproc) as def`.execute(db)).rows[0]!.def;
    await sql.raw(`create or replace function br_today(org uuid) returns date language sql stable as $$ select date '2027-03-22' from organization where id = org $$`).execute(db);
    // A meeting with five of nine members present, so that votes can be written without the pages of the other lanes.
    const { id: term_id } = await db.selectFrom('council_term').select('id').executeTakeFirstOrThrow();
    const chair = await db.selectFrom('mandate').select('id').executeTakeFirstOrThrow();
    for (const first_name of ['Lena', 'Hanno', 'Axel', 'Bodo']) {
      const person = await db.insertInto('person').values({ organization_id, first_name, last_name: 'Beispiel' }).returning('id').executeTakeFirstOrThrow();
      mandates.push((await db.insertInto('mandate').values({ organization_id, term_id, person_id: person.id, kind: 'member', starts_on: '2026-05-01' }).returning('id').executeTakeFirstOrThrow()).id);
    }
    meetingId = (await db.insertInto('meeting').values({ organization_id, term_id, held_on: '2027-03-22', starts_at: '13:00', place: 'BR-Büro' }).returning('id').executeTakeFirstOrThrow()).id;
    for (const mandate_id of [chair.id, ...mandates]) await db.insertInto('participant').values({ organization_id, meeting_id: meetingId, mandate_id, role: 'member' }).execute();
    await db.insertInto('minutes').values({ organization_id, meeting_id: meetingId, begun_at: '13:00' }).execute();
    await db.updateTable('participant').set({ present: true, mode: 'room' }).where('meeting_id', '=', meetingId).execute();
    importId = (await db.insertInto('import_run').values({ organization_id, layout: 'cases', file_name: 'beispiel.csv', rows_encrypted: 'x' }).returning('id').executeTakeFirstOrThrow()).id;
  });
});

test.afterAll(async () => {
  if (clock) await withDb(async (db) => {
    await sql.raw(clock).execute(db);
    // The specs of the other lanes find the council as it was.
    await db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      for (const t of ['attachment', 'case_reply', 'resolution', 'agenda_item', 'minutes', 'participant', 'meeting', 'council_case', 'import_run'] as const) await tx.deleteFrom(t).execute();
      if (mandates.length) await tx.deleteFrom('mandate').where('id', 'in', mandates).execute();
      await sql`delete from number_sequence where kind = 'case'`.execute(tx);
    });
  });
});

let no = 15;
/** An adopted resolution on this case. */
const adopt = (caseId: string) => withDb(async (db, organization_id) => {
  const item = await db.insertInto('agenda_item').values({ organization_id, meeting_id: meetingId, position: ++no, title: `Personelle Maßnahme ${no}`, goal: 'resolution', case_id: caseId, announced_at: new Date() }).returning('id').executeTakeFirstOrThrow();
  await db.insertInto('resolution').values({ organization_id, meeting_id: meetingId, item_id: item.id, resolution_year: 2027, resolution_no: no, wording_encrypted: encrypt('Beschlossen wie besprochen.'), votes_yes: 4, votes_no: 1, votes_abstained: 0 }).execute();
});
const add = async (page: Page, body: object) => {
  const r = await page.request.post('/api/v1/cases', { headers: { 'idempotency-key': randomUUID() }, data: { receivedBy: 'chair', documents: 'complete', ...body } });
  expect(r.status(), await r.text()).toBe(201);
  return (await r.json()) as CaseDetail;
};
const open = async (page: Page, id: string) => { await page.goto(`/app/anfragen/${id}`); await expect(page.getByRole('heading', { level: 1, name: /Vorgang 2027\// })).toBeVisible(); };
/** Both widths without sideways scrolling and both themes without serious axe findings; pictures when SHOTS names a folder. */
async function look(page: Page, name: string) {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // Polled: right after a change of language the page is still laying itself out.
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${width}`).toBe(true);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.waitForTimeout(150);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.filter((v) => ['serious', 'critical'].includes(v.impact!)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), `${name} ${width} ${colorScheme}`).toEqual([]);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${width}-${colorScheme}.png`, fullPage: true });
    }
  }
}
test.setTimeout(180_000);

test('line 1: ten requests stand in four groups in the order in which they need an answer', async ({ page }) => {
  await signIn(page);
  // F6 by hand on a phone: only the kind is known.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/app/anfragen');
  await expect(page.getByText('Keine offene Anfrage')).toBeVisible();
  await page.getByRole('button', { name: 'Anfrage eintragen' }).click();
  const form = page.getByRole('dialog');
  await form.getByText('Umgruppierung', { exact: true }).click();
  await look(page, 'case-form');
  await page.setViewportSize({ width: 390, height: 900 });
  await form.getByRole('button', { name: 'Anfrage eintragen' }).click();
  await expect(page.getByRole('heading', { name: 'Es fehlen noch Angaben' })).toBeVisible();
  await expect(page.getByText('Letzter Tag unklar', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Ohne Antwort: Ja, Stand unklar' })).toBeVisible();
  await look(page, 'case-missing');

  const person = (n: string) => ({ firstName: 'Erna', lastName: `Muster-${n}` });
  await add(page, { kind: 'hiring', receivedOn: '2027-03-15', receivedAt: '10:15', person: person('F1'), department: 'Lager' });
  const F2 = await add(page, { kind: 'transfer', receivedOn: '2027-03-19', person: person('F2') });
  const F3 = await add(page, { kind: 'dismissal_ordinary', receivedOn: '2027-03-18', receivedAt: '19:40', person: person('F3') });
  await add(page, { kind: 'dismissal_extraordinary', receivedOn: '2027-03-18', person: person('F4') });
  await add(page, { kind: 'hiring', receivedOn: '2027-03-16', documents: 'incomplete', person: person('F5') });
  const F7 = await add(page, { kind: 'hiring', receivedOn: '2027-03-10', person: person('F7') });
  await add(page, { kind: 'grading', receivedOn: '2027-03-09', person: person('F8') });
  await add(page, { kind: 'dismissal_unknown', receivedOn: '2027-03-17', person: person('F9') });
  const F10 = await add(page, { kind: 'transfer', receivedOn: '2027-03-10', person: person('F10') });
  await withDb((db, organization_id) => db.insertInto('case_reply').values([
    { organization_id, case_id: F7.id, kind: 'consent', import_id: importId, written_on: '2027-03-15', delivered_on: '2027-03-16', delivered_to: 'Personalbüro', proof: 'witness', proof_note: 'Lena war dabei' },
    { organization_id, case_id: F10.id, kind: 'consent', import_id: importId, written_on: '2027-03-15' },
  ]).execute());

  await page.goto('/app/anfragen');
  const group = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('listitem');
  // By number: F6 was entered first, then F1 to F5 and F7 to F10.
  const numbers = async (name: string) => (await group(name).locator('.nr').allTextContents()).map((t) => Number(/2027\/(\d+)/.exec(t)![1]));
  await expect(group('Klären')).toHaveCount(3);
  expect([await numbers('Klären'), await numbers('Heute'), await numbers('Läuft'), await numbers('Beantwortet')]).toEqual([[1, 8, 10], [5, 9, 2], [6, 4, 3], [7]]);
  await expect(page.locator('main')).not.toContainText('Muster-');
  await expect(group('Heute').first()).toContainText('Heute ist der letzte Tag');
  await expect(group('Klären').nth(2).getByRole('link', { name: /^Zugang eintragen/ })).toBeVisible();
  await look(page, 'case-list');

  // The same groups stand on the overview, and a search by name goes by POST.
  await page.goto('/app/');
  await expect(group('Heute')).toHaveCount(3);
  await look(page, 'case-overview');
  await page.goto('/app/anfragen');
  await page.getByLabel('Name der betroffenen Person').fill('muster-f4');
  await page.getByRole('button', { name: 'Name suchen' }).click();
  await expect(page.getByRole('heading', { name: 'Eine Anfrage gefunden' })).toBeVisible();
  expect(page.url()).not.toContain('muster');

  // The moved day beside the plain one, with the holidays by name; a late hour is a note, not another day.
  await open(page, F2.id);
  await expect(page.getByText('Letzter Tag nach Euren Angaben: 30.03.2027')).toBeVisible();
  await expect(page.getByText('wäre es 26.03.2027')).toBeVisible();
  await expect(page.getByRole('row', { name: /Karfreitag/ })).toContainText('26.03.2027');
  await expect(page.getByRole('row', { name: /Ostermontag/ })).toContainText('29.03.2027');
  // Row heads stay in their rows when the page is scrolled.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  expect(await page.locator('.rechnung tbody tr').evaluateAll((rows) => rows.every((r) => Math.abs(r.children[0]!.getBoundingClientRect().top - r.children[1]!.getBoundingClientRect().top) < 2))).toBe(true);
  await look(page, 'case-moved');
  await open(page, F3.id);
  await expect(page.getByText('Letzter Tag nach Euren Angaben: 25.03.2027')).toBeVisible();
  await expect(page.getByText('Nach Büroschluss angekommen')).toBeVisible();
});

test('line 6: the No to F1 counts only with its recorded arrival', async ({ page }) => {
  await signIn(page);
  const { items } = await (await page.request.get('/api/v1/cases?kind=hiring&open=true')).json() as { items: CaseDetail[] };
  const f1 = items.find((c) => c.receivedOn === '2027-03-15')!;
  await open(page, f1.id);
  await expect(page.getByRole('heading', { name: 'Ohne Beschluss gibt es keine Antwort' })).toBeVisible();
  await look(page, 'case-agenda');
  await adopt(f1.id);
  await open(page, f1.id);
  await page.getByText('Zustimmung verweigern', { exact: true }).click();
  await page.getByRole('textbox', { name: /^Begründung/ }).fill('Die Stelle war im Betrieb nicht ausgeschrieben.');
  await page.getByRole('button', { name: 'Brief anlegen' }).click();
  // Without a ground of the statute there is no refusal.
  await expect(page.getByRole('alert')).toBeInViewport();
  await page.getByText('eine nach § 93 erforderliche Ausschreibung').click();
  await look(page, 'case-reply');
  await page.getByRole('button', { name: 'Brief anlegen' }).click();

  await expect(page.getByRole('heading', { name: 'Brief übergeben und Zugang eintragen' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Ohne Antwort: Ja, zu 86 Prozent abgelaufen' })).toBeVisible();
  const href = await page.getByRole('link', { name: 'Brief öffnen (PDF)' }).first().getAttribute('href');
  const pdf = await page.request.get(href!);
  expect([pdf.status(), pdf.headers()['content-type']]).toEqual([200, 'application/pdf']);
  await look(page, 'case-delivery');
  await page.getByLabel('Uhrzeit (wenn bekannt)').fill('15:40');
  await page.getByLabel('Wer hat sie beim Arbeitgeber angenommen?').fill('Frau Muster, Personalbüro');
  await page.getByRole('button', { name: 'Zugang eintragen' }).first().click();
  await expect(page.getByRole('img', { name: 'Eure Antwort: Nein' })).toBeVisible();
  await expect(page.getByText('Angekommen am 22.03.2027', { exact: true })).toBeVisible();
  await expect(page.getByText(/um 15:40 Uhr bei Frau Muster/)).toBeVisible();

  await page.getByLabel('Datei', { exact: true }).setInputFiles({ name: 'Schreiben.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 Beispiel') });
  await page.getByLabel('Vom Arbeitgeber ausdrücklich als geheim gekennzeichnet').check();
  await page.getByRole('button', { name: 'Datei ablegen' }).click();
  await expect(page.getByText('vom Arbeitgeber als geheim gekennzeichnet')).toBeVisible();
  await look(page, 'case-answered');
  await page.getByRole('button', { name: 'Vorgang abschließen' }).click();
  await expect(page.getByRole('heading', { name: 'Dieser Vorgang ist abgeschlossen' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Angaben ändern' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Wieder öffnen' }).click();
  await page.getByLabel('Warum?').fill('Der Arbeitgeber hat nachgefragt.');
  await page.getByRole('dialog').getByRole('button', { name: 'Wieder öffnen' }).click();
  await expect(page.getByRole('heading', { name: 'Vorgang abschließen' })).toBeVisible();
});

test('line 11: two dismissals in one letter, a statement to an authority, a protected member', async ({ page }) => {
  await signIn(page);
  const both = await add(page, { kind: 'dismissal_both', receivedOn: '2027-03-22' });
  await adopt(both.id);
  await open(page, both.id);
  // Two words, each with its own last day.
  await expect(page.getByRole('img', { name: /^Ohne Antwort: Nichts/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Ohne Antwort: Ja/ })).toBeVisible();
  await look(page, 'case-both');
  const answer = async (kind: string, more: () => Promise<void>) => {
    await page.getByText(kind, { exact: true }).click();
    // A final answer ends the hearing early, and the page says so before the letter is written.
    await expect(page.getByText(/2 AZR 345\/15/)).toBeVisible();
    await more();
    await page.getByRole('textbox', { name: /^Begründung/ }).fill('Erna Beispielfrau war an diesem Tag nicht im Betrieb.');
    await page.getByRole('button', { name: 'Brief anlegen' }).click();
    await page.getByLabel('Wer hat sie beim Arbeitgeber angenommen?').fill('Personalbüro');
    await page.getByRole('button', { name: 'Zugang eintragen' }).first().click();
  };
  await answer('Bedenken mitteilen', () => page.getByText('Nur auf die fristlose', { exact: true }).click());
  // One period is still open, so the case asks for the second letter.
  await expect(page.getByRole('heading', { name: 'Antwort schreiben' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Ohne Antwort: Ja/ })).toBeVisible();
  await answer('Widersprechen', () => page.getByText('der zu kündigende Arbeitnehmer an einem anderen Arbeitsplatz').click());
  await expect(page.getByRole('heading', { name: 'Vorgang abschließen' })).toBeVisible();
  await expect(page.getByText('Beantwortet', { exact: true })).toBeVisible();

  const mass = await add(page, { kind: 'other', dueOn: '2027-04-06', dueSetBy: 'Agentur für Arbeit' });
  await adopt(mass.id);
  await open(page, mass.id);
  await page.getByText('Stellung nehmen', { exact: true }).click();
  await page.getByRole('textbox', { name: /^Begründung/ }).fill('Der Betriebsrat hält zwölf Entlassungen für vermeidbar.');
  await page.getByLabel('Behörde statt Arbeitgeber').fill('Agentur für Arbeit Musterstadt');
  await page.getByRole('button', { name: 'Brief anlegen' }).click();
  await expect(page.getByText(/Der Arbeitgeber bekommt eine Abschrift/)).toBeVisible();
  await look(page, 'case-authority');

  // § 103: no ground of § 99 is asked for, and the app names no period.
  const own = await add(page, { kind: 'protected_person', receivedOn: '2027-03-19' });
  await adopt(own.id);
  await open(page, own.id);
  await page.getByText('Zustimmung verweigern', { exact: true }).click();
  await expect(page.getByRole('group', { name: 'Gründe aus dem Gesetz' })).toHaveCount(0);
  await page.getByRole('textbox', { name: /^Begründung/ }).fill('Der Vorwurf trifft nicht zu.');
  await page.getByRole('button', { name: 'Brief anlegen' }).click();
  await expect(page.getByRole('heading', { name: 'Brief übergeben und Zugang eintragen' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Das Gesetz nennt hier keine Frist.' })).toBeVisible();
  await look(page, 'case-protected');
});

test('legal review: who may receive, a run-out period, an extension, and nothing in time without a last day', async ({ page }) => {
  await signIn(page);
  const de = async () => { await page.setViewportSize({ width: 1280, height: 900 }); await page.locator('.rail').getByRole('button', { name: /Switch to Deutsch/ }).click(); await expect(page.locator('.rail').getByRole('link', { name: 'Anfragen' })).toBeVisible(); };
  const en = async () => { await page.setViewportSize({ width: 1280, height: 900 }); await page.locator('.rail').getByRole('button', { name: /Wechseln zu English/ }).click(); await expect(page.locator('.rail').getByRole('link', { name: 'Requests' })).toBeVisible(); };

  // F4: taken by another member. Without the fact there is no last day; with "no" the day of the chair counts.
  const other = await add(page, { kind: 'dismissal_ordinary', receivedOn: '2027-03-17', receivedBy: 'other', reachedChairOn: '2027-03-18' });
  await open(page, other.id);
  await expect(page.getByText(/^Letzter Tag unklar/).first()).toBeVisible();
  const may = page.getByRole('group', { name: /Durfte dieses Mitglied Post für den Betriebsrat annehmen/ });
  await expect(may).toBeVisible();
  await look(page, 'legal-receiver');
  await en();
  await look(page, 'legal-receiver-en');
  await de();
  // F1: while the period runs, only a resolution offers to say nothing.
  const quiet = page.getByRole('dialog').getByRole('radio', { name: /Bewusst ohne Stellungnahme/ });
  await page.getByRole('button', { name: 'Vorgang abschließen' }).click();
  await expect(quiet).toHaveCount(0);
  await page.keyboard.press('Escape');
  await adopt(other.id);
  await open(page, other.id);
  await page.getByRole('button', { name: 'Vorgang abschließen' }).click();
  await expect(quiet).toHaveCount(1);
  await look(page, 'legal-close');
  await page.keyboard.press('Escape');
  await may.getByText('Nein', { exact: true }).click();
  await page.getByRole('button', { name: 'Angabe speichern' }).click();
  await expect(page.getByText('Letzter Tag nach Euren Angaben: 25.03.2027')).toBeVisible();

  // F6 and F7: a week, the objection, and an agreed later day.
  const runOut = await add(page, { kind: 'dismissal_run_out', receivedOn: '2027-03-15' });
  await adopt(runOut.id);
  await open(page, runOut.id);
  await expect(page.getByText('Heute ist der letzte Tag').first()).toBeVisible();
  await expect(page.getByText('Mit Grund und Begründung, § 102 Abs. 3 BetrVG entsprechend')).toBeVisible();
  await page.getByRole('button', { name: 'Angaben ändern' }).click();
  const facts = page.getByRole('dialog');
  await facts.getByLabel('Neuer letzter Tag').scrollIntoViewIfNeeded();
  await look(page, 'legal-facts');
  await page.keyboard.press('Escape');
  await en();
  await page.getByRole('button', { name: 'Change the details' }).click();
  await look(page, 'legal-facts-en');
  await page.keyboard.press('Escape');
  await de();

  // F5: on the last day without a time the page says what still decides. F8: § 103 has no last day, so no tick.
  const deliver = (id: string, kind: 'consent' | 'concerns') => withDb((db, organization_id) => db.insertInto('case_reply').values({ organization_id, case_id: id, kind, import_id: importId, written_on: '2027-03-22', delivered_on: '2027-03-22', delivered_to: 'Personalbüro', proof: 'witness', proof_note: 'Lena war dabei' }).execute());
  await open(page, runOut.id);
  await page.getByText('Widersprechen', { exact: true }).click();
  await page.getByRole('textbox', { name: /^Begründung/ }).fill('Ein Platz in der Nachtschicht ist frei.');
  await page.getByText('der zu kündigende Arbeitnehmer an einem anderen Arbeitsplatz').click();
  await page.getByRole('button', { name: 'Brief anlegen' }).click();
  await expect(page.getByText(/Übergebt die Antwort während der Bürozeit/)).toBeVisible();
  await look(page, 'legal-delivery');
  await page.getByLabel('Wer hat sie beim Arbeitgeber angenommen?').fill('Personalbüro');
  await page.getByRole('button', { name: 'Zugang eintragen' }).first().click();
  await expect(page.getByText(/Das zählt nur, wenn die Antwort während der üblichen Bürozeit/)).toBeVisible();
  await look(page, 'legal-office-hours');
  const own = await add(page, { kind: 'protected_person', receivedOn: '2027-03-10' });
  await deliver(own.id, 'consent');
  await open(page, own.id);
  await expect(page.getByText('Der letzte Tag stand nicht fest.')).toBeVisible();
  await expect(page.getByText(/nach dem letzten Tag/)).toHaveCount(0);
  await look(page, 'legal-no-last-day');
});

test('without the required second factor the lists say to set one up, not to reload', async ({ page }) => {
  await signIn(page);
  const { totp_enabled_at } = await withDb((db) => db.selectFrom('app_user').select('totp_enabled_at').where('totp_enabled_at', 'is not', null).executeTakeFirstOrThrow());
  const account = (await (await page.request.get('/api/v1/auth/me')).json()).id as string;
  // The council requires it and the chair has none; put back at the end.
  const missing = (on: boolean) => withDb(async (db) => {
    await db.updateTable('council_settings').set({ factor_for_cases: on }).execute();
    await db.updateTable('app_user').set({ totp_enabled_at: on ? null : totp_enabled_at }).where('id', '=', account).execute();
  });
  await missing(true);
  try {
    for (const path of ['/app/anfragen', '/app/']) {
      await page.goto(path);
      await expect(page.locator('main').getByRole('alert').filter({ hasText: 'Richte zuerst die Anmeldung mit zweitem Faktor ein.' })).toBeVisible();
      await expect(page.getByText(/Lade die Seite neu/)).toHaveCount(0);
    }
    await look(page, 'legal-factor');
  } finally { await missing(false); }
});
