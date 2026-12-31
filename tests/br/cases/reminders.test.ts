import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { runCaseReminders } from '../../../src/server/br/reminders.ts';
import { setMailer } from '../../../src/server/mail/transport.ts';
import { testApp } from '../../helpers.ts';
import { checkMail, type Mail } from '../../mail-check.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil } from '../fixtures.ts';
import './setup.ts';

/** Reminders of design section 3.6, in March 2027 (Berlin is one hour ahead of UTC). */
const ctx = await testApp();
const { db } = ctx;
let o: ExampleCouncil, no = 10, id: string;
let sent: Mail[] = [], refuse = false;
beforeAll(async () => {
  o = await exampleCouncil(ctx);
  await db.updateTable('council_case').set({ closed_on: o.today, closed_as: 'withdrawn', closed_reason: 'Beispiel', calculation: '{}' }).execute();
  setMailer({ sendMail: async (m: Mail) => { if (refuse) throw new Error('no relay'); sent.push(m); return {}; } } as never);
});
beforeEach(async () => {
  await db.updateTable('council_case').set({ closed_on: o.today, closed_as: 'withdrawn', closed_reason: 'Beispiel', calculation: '{}' }).where('closed_on', 'is', null).execute();
  sent = [];
  id = await o.addCase(++no, '2027-03-15');
});
afterAll(() => { setMailer(null); return ctx.close(); });
const run = async (at: string) => { sent = []; const n = await runCaseReminders(db, new Date(at)); expect(sent).toHaveLength(n); return sent.map((m) => [m.to, m.subject]); };
const to = (...who: string[]) => who.map((w) => `${w}@example.org`);
const change = (values: object) => db.updateTable('council_case').set(values).where('id', '=', id).execute();

it('tells chair, deputy and the member in charge once per stage, by day and never by night', async () => {
  await change({ responsible_mandate_id: o.mandates.member });
  expect(await run('2027-03-15T05:59:00Z')).toEqual([]);
  expect(await run('2027-03-15T18:00:00Z')).toEqual([]);
  const first = await run('2027-03-15T06:00:00Z');
  expect(first.map((m) => m[0]).sort()).toEqual(to('deputy', 'member', 'otto'));
  expect(first[0]![1]).toBe(`Neu: Vorgang ${o.year}/0${no} (§ 99 BetrVG)`);
  expect(await run('2027-03-15T07:00:00Z')).toEqual([]);
  expect(await run('2027-03-17T07:00:00Z')).toEqual([]);
  for (const [at, stage] of [['2027-03-18', 'Bald fällig'], ['2027-03-22', 'Letzter Tag'], ['2027-03-23', 'Abgelaufen']]) {
    expect((await run(`${at}T07:00:00Z`)).map((m) => m[1]), at).toEqual(Array(3).fill(`${stage}: Vorgang ${o.year}/0${no} (§ 99 BetrVG)`));
    expect(await run(`${at}T08:00:00Z`), at).toEqual([]);
  }
  expect(await run('2027-03-24T07:00:00Z')).toEqual([]);
});

it('says nothing about whom it concerns, in both languages', async () => {
  await db.updateTable('app_user').set({ ui_language: 'en' }).where('email', '=', 'deputy@example.org').execute();
  await change({ responsible_mandate_id: null, received_on: '2027-03-15', kind: 'dismissal_both', documents: 'incomplete' });
  await run('2027-03-15T07:00:00Z');
  const all = [...sent];
  await run('2027-03-18T07:00:00Z');
  all.push(...sent);
  expect(all).toHaveLength(4);
  for (const m of all) {
    checkMail(m, m.to.startsWith('deputy') ? 'en' : 'de', `${config.publicUrl}/app`);
    expect(m.subject + m.text + m.html).not.toMatch(new RegExp(`${EMPLOYEE.first}|${EMPLOYEE.last}|Lager|Kündigung|dismissal`, 'i'));
    expect(m.text).toContain(`${config.publicUrl}/app/anfragen/${id}`);
  }
  expect(sent.find((m) => m.to.startsWith('otto'))!.text).toContain('Antwortet vorsorglich bis 18.03.2027.');
  await db.updateTable('app_user').set({ ui_language: null }).execute();
});

it('reminds again when a fact moves the day, and stops with the delivery', async () => {
  await run('2027-03-15T07:00:00Z');
  expect(await run('2027-03-22T07:00:00Z')).toHaveLength(2);
  await change({ received_on: '2027-03-16' });
  expect((await run('2027-03-22T08:00:00Z')).map((m) => m[1]!.split(':')[0])).toEqual(['Bald fällig', 'Bald fällig']);
  const imported = await db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'cases', file_name: 'x.csv', rows_encrypted: 'x' }).returning('id').executeTakeFirstOrThrow();
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx); // the delivery lies in the future of the real clock
    await tx.insertInto('case_reply').values({ organization_id: o.organizationId, case_id: id, kind: 'consent', import_id: imported.id, written_on: '2027-03-22', delivered_on: '2027-03-22', delivered_to: 'Personalbüro', proof: 'witness', proof_note: 'Lena' }).execute();
  });
  expect(await run('2027-03-23T07:00:00Z')).toEqual([]);
  expect(await run('2027-03-24T07:00:00Z')).toEqual([]);
});

/** A letter that arrived in March 2027, which lies in the future of the real clock. */
const arrived = (kind: 'ask_documents' | 'refuse' | 'dispute_urgency', on: string) => db.transaction().execute(async (tx) => {
  await sql`set local session_replication_role = replica`.execute(tx);
  await tx.insertInto('case_reply').values({ organization_id: o.organizationId, case_id: id, kind, import_id: (await tx.selectFrom('import_run').select('id').executeTakeFirstOrThrow()).id, written_on: on, delivered_on: on, delivered_to: 'Personalbüro', proof: 'witness', proof_note: 'Lena' }).execute();
});

it('goes by the first receipt first, although later papers moved the last day', async () => {
  await arrived('ask_documents', '2027-03-16');
  await change({ completed_on: '2027-03-19' });
  await run('2027-03-15T07:00:00Z');
  expect((await run('2027-03-22T07:00:00Z')).map((m) => m[1]!.split(':')[0])).toEqual(['Letzter Tag', 'Letzter Tag']);
  expect(sent[0]!.text).toContain('Letzter Tag nach Euren Angaben ist der 30.03.2027. Antwortet vorsorglich bis 22.03.2027');
  expect((await run('2027-03-23T07:00:00Z')).map((m) => m[1]!.split(':')[0])).toEqual(['Jetzt antworten', 'Jetzt antworten']);
  expect(sent[0]!.text).toContain('Der vorsorgliche Tag nach dem ersten Eingang, der 22.03.2027, ist vorbei.');
  expect((await run('2027-03-30T07:00:00Z')).map((m) => m[1]!.split(':')[0])).toEqual(['Letzter Tag', 'Letzter Tag']);
});

it('asks every working day to dispute the urgency, also after a refusal', async () => {
  await run('2027-03-15T07:00:00Z');
  await change({ provisional_on: '2027-03-16' });
  expect(await run('2027-03-16T07:00:00Z')).toHaveLength(2);
  expect(sent[0]!.text).toContain('Wollt Ihr die Dringlichkeit bestreiten, dann sofort.');
  expect(await run('2027-03-16T12:00:00Z')).toEqual([]);
  await arrived('refuse', '2027-03-17');
  expect([(await run('2027-03-18T07:00:00Z')).length, (await run('2027-03-20T07:00:00Z')).length, (await run('2027-03-22T07:00:00Z')).length]).toEqual([2, 0, 2]);
  await arrived('dispute_urgency', '2027-03-22');
  expect(await run('2027-03-23T07:00:00Z')).toEqual([]);
});

it('asks every Monday while the day of receipt is missing', async () => {
  await change({ received_on: null });
  expect(await run('2027-03-16T07:00:00Z')).toHaveLength(2);
  expect(await run('2027-03-19T07:00:00Z')).toEqual([]);
  expect((await run('2027-03-22T07:00:00Z')).map((m) => m[1]!.split(':')[0])).toEqual(['Eingang fehlt', 'Eingang fehlt']);
  expect(sent[0]!.text).toContain('Der Tag des Eingangs fehlt.');
  expect(await run('2027-03-22T09:00:00Z')).toEqual([]);
  expect(await run('2027-03-29T07:00:00Z')).toHaveLength(2);
});

it('tries again after a refused mail, and two runs at once send one mail each', async () => {
  refuse = true;
  expect(await run('2027-03-15T07:00:00Z')).toEqual([]);
  refuse = false;
  const n = await Promise.all([1, 2].map(() => runCaseReminders(db, new Date('2027-03-15T08:00:00Z'))));
  expect(n[0]! + n[1]!).toBe(2);
  expect(sent.map((m) => m.to).sort()).toEqual(to('deputy', 'otto'));
});

it('sends nothing from a demo', async () => {
  config.demoMode = true;
  try { expect(await run('2027-03-15T07:00:00Z')).toEqual([]); } finally { config.demoMode = false; }
  await db.updateTable('organization').set({ is_demo: true }).execute();
  expect(await run('2027-03-15T07:00:00Z')).toEqual([]);
});
