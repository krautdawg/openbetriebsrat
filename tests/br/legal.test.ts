import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { CaseDetail } from '../../src/shared/br/cases.ts';
import type { Resolution, Session } from '../../src/shared/br/session.ts';
import { testApp, reset } from '../helpers.ts';
import { clock } from './cases/setup.ts';
import { exampleCouncil, type ExampleCouncil } from './fixtures.ts';

/** The findings of the legal review of 29 December 2026 with its own examples, through the API. The bare calculations are in deadline.test.ts. */
const ctx = await testApp();
const { db } = ctx;
const day = await clock(db);
afterAll(async () => { await day.restore(); await ctx.close(); });

let o: ExampleCouncil;
const complete = { receivedBy: 'chair', documents: 'complete' };
type Answer<T> = { status: number; body: T & { type?: string; title?: string; detail?: string } };
const call = async <T = CaseDetail>(method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object): Promise<Answer<T>> => {
  const r = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: o.cookies.chair, 'if-match': '*', ...(method === 'POST' && { 'idempotency-key': crypto.randomUUID() }) }, ...(method !== 'GET' && { payload: payload ?? {} }) });
  return { status: r.statusCode, body: r.json() };
};
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1);
const add = async (body: object) => { const r = await call('POST', '/cases', body); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body; };
const start = async (on: string) => { await day.set(on); await reset(db); o = await exampleCouncil(ctx); };
/** Another open meeting on this day with one item, four members in the room. */
async function meetingOn(heldOn: string, caseId: string | null) {
  const org = { organization_id: o.organizationId };
  const g = await db.insertInto('meeting').values({ ...org, term_id: o.termId, held_on: heldOn, starts_at: '10:00', place: 'BR-Büro' }).returning('id').executeTakeFirstOrThrow();
  const i = await db.insertInto('agenda_item').values({ ...org, meeting_id: g.id, position: 1, title: 'Personelle Maßnahme', goal: 'resolution', case_id: caseId, announced_at: new Date() }).returning('id').executeTakeFirstOrThrow();
  await db.insertInto('participant').values((['chair', 'deputy', 'member', 'absent'] as const).map((w) => ({ ...org, meeting_id: g.id, mandate_id: o.mandates[w], role: 'member' as const, present: true, mode: 'room' as const }))).execute();
  await db.insertInto('minutes').values({ ...org, meeting_id: g.id }).execute();
  return { meetingId: g.id, itemId: i.id };
}
const vote = (itemId: string, yes: number, no: number, more: object = {}) => call<Resolution>('POST', `/agenda-items/${itemId}/resolutions`, { wording: 'Der Betriebsrat verweigert die Zustimmung.', yes, no, abstained: 0, ...more });
const again = async (m: { meetingId: string }) => (await call<Session>('GET', `/meetings/${m.meetingId}/minutes`)).body.items[0]!.again;

describe('F1: a running request is closed without a statement only on a resolution', () => {
  beforeEach(() => start('2027-01-13'));
  const silent = (id: string) => call('POST', `/cases/${id}/close`, { as: 'no_statement', reason: 'So beschlossen' });

  it('refuses without a vote and after a rejected one, takes an adopted one', async () => {
    const c = await add({ ...complete, kind: 'dismissal_ordinary', receivedOn: '2027-01-12' });
    expect(c.periods[0]!.endsOn).toBe('2027-01-19');
    const r = await silent(c.id);
    expect([r.status, type(r)]).toEqual([409, 'no-statement-resolution']);
    expect(`${r.body.title} ${r.body.detail}`).toBe('Die Frist läuft noch. Ohne Beschluss lässt sich die Anfrage nicht als „Bewusst ohne Stellungnahme“ abschließen. Stimmt in einer Sitzung darüber ab oder wartet den letzten Tag ab.');
    expect((await vote((await meetingOn('2027-01-13', c.id)).itemId, 1, 3)).body.adopted).toBe(false);
    expect(type(await silent(c.id))).toBe('no-statement-resolution');
    expect((await vote((await meetingOn('2027-01-13', c.id)).itemId, 3, 1)).body.adopted).toBe(true);
    expect((await silent(c.id)).body.closedAs).toBe('no_statement');
  });

  it('refuses while a fact is missing, and leaves the withdrawal of the employer free', async () => {
    const c = await add({ kind: 'dismissal_ordinary' });
    expect(type(await silent(c.id))).toBe('no-statement-resolution');
    expect((await call('POST', `/cases/${c.id}/close`, { as: 'withdrawn', reason: 'Zurückgenommen' })).body.closedAs).toBe('withdrawn');
  });
});

describe('F2: the second vote after a suspension does not wait beyond the period of the request', () => {
  beforeEach(() => start('2027-03-18'));
  /** The council refuses on Thursday 18 March, the SBV asks for the suspension on Friday. */
  async function suspended(receivedOn: string) {
    const c = await add({ ...complete, kind: 'hiring', receivedOn });
    const first = (await vote((await meetingOn('2027-03-18', c.id)).itemId, 3, 1)).body;
    await day.set('2027-03-19');
    expect((await call<Resolution>('PUT', `/resolutions/${first.id}/suspension`, { by: 'sbv', on: '2027-03-19' })).body.suspension!.restsUntil).toBe('2027-03-25');
    await day.set('2027-03-22');
    return { caseId: c.id, first };
  }

  it('on the last day of the request, though the resolution rests until Thursday', async () => {
    const { caseId, first } = await suspended('2027-03-15');
    const m = await meetingOn('2027-03-22', caseId);
    expect(await again(m)).toEqual([{ id: first.id, number: first.number, needsAgreement: false }]);
    const second = await vote(m.itemId, 4, 0, { confirmsId: first.id });
    expect(second.body).toMatchObject({ adopted: true, confirmsId: first.id });
    const letter = await call('POST', `/cases/${caseId}/replies`, { kind: 'refuse', resolutionId: second.body.id, grounds: [2], reasons: 'Andere Gründe.' });
    expect(letter.status, JSON.stringify(letter.body)).toBe(201);
  });

  it('else only when the body that asked for it agrees, which the vote records', async () => {
    const { caseId, first } = await suspended('2027-03-18'); // Good Friday: the last day is 25 March, inside the rest
    await db.updateTable('council_case').set({ received_on: '2027-03-19' }).where('id', '=', caseId).execute(); // now 30 March
    const m = await meetingOn('2027-03-22', caseId);
    expect(await again(m)).toEqual([{ id: first.id, number: first.number, needsAgreement: true }]);
    const early = await vote(m.itemId, 4, 0, { confirmsId: first.id });
    expect(type(early)).toBe('still-resting');
    expect(`${early.body.title} ${early.body.detail}`).toBe('Der Beschluss ruht bis zum 25.03.2027. Früher stimmt Ihr nur neu ab, wenn die Frist der Anfrage vorher endet oder die Vertretung, die die Aussetzung beantragt hat, einverstanden ist.');
    expect((await vote(m.itemId, 4, 0, { confirmsId: first.id, bodyAgrees: true })).body).toMatchObject({ confirmsId: first.id, bodyAgreed: true });
  });
});

describe('F3: the person of the case never votes on it', () => {
  beforeEach(() => start('2027-02-04'));
  const NOTE = 'wird für die Beschlussfähigkeit gebraucht';

  it('whatever reason is written down: the route names them, the database refuses', async () => {
    const c = await add({ ...complete, kind: 'regrading', receivedOn: '2027-02-01' });
    await db.updateTable('council_case').set({ person_id: o.people.member }).where('id', '=', c.id).execute();
    const m = await meetingOn('2027-02-04', c.id);
    const r = await call('PUT', `/agenda-items/${m.itemId}/absences`, { absences: [], note: NOTE });
    expect([r.status, type(r)]).toEqual([409, 'voter-own-case']);
    expect(`${r.body.title} ${r.body.detail}`).toBe('Dieser Vorgang betrifft Lena Muster selbst. Lena Muster berät und stimmt dabei nicht mit; an dieser Stelle kommt das Ersatzmitglied (§ 25 Abs. 1 BetrVG).');
    await db.updateTable('agenda_item').set({ affected_note_encrypted: 'v1:x' }).where('id', '=', m.itemId).execute();
    expect(type(await vote(m.itemId, 3, 1))).toBe('voter-own-case');
    const lena = await db.selectFrom('participant').select('id').where('meeting_id', '=', m.meetingId).where('mandate_id', '=', o.mandates.member).executeTakeFirstOrThrow();
    expect((await call('PUT', `/agenda-items/${m.itemId}/absences`, { absences: [{ participantId: lena.id, reason: 'affected' }] })).status).toBe(200);
    // Without her three of seven are left: a substitute has to come.
    expect(type(await vote(m.itemId, 3, 0))).toBe('no-quorum');
  });

  it('nor afterwards, by naming them as the person of a case they voted on', async () => {
    const c = await add({ ...complete, kind: 'regrading', receivedOn: '2027-02-01' });
    expect((await vote((await meetingOn('2027-02-04', c.id)).itemId, 3, 1)).status).toBe(201);
    const name = (firstName: string, lastName: string) => call('PATCH', `/cases/${c.id}`, { person: { firstName, lastName } });
    await expect(db.updateTable('council_case').set({ person_id: o.people.member }).where('id', '=', c.id).execute()).rejects.toMatchObject({ constraint: 'voter_own_case' });
    expect((await name('Erna', 'Beispielfrau')).status).toBe(200);
  });

  it('while a member named by hand may, with a reason', async () => {
    const c = await add({ ...complete, kind: 'hiring', receivedOn: '2027-02-01', affectedMandateId: o.mandates.member });
    const m = await meetingOn('2027-02-04', c.id);
    expect(type(await call('PUT', `/agenda-items/${m.itemId}/absences`, { absences: [] }))).toBe('voter-affected');
    expect((await call('PUT', `/agenda-items/${m.itemId}/absences`, { absences: [], note: 'Mitbewerberin, nicht selbst betroffen.' })).status).toBe(200);
    expect((await vote(m.itemId, 3, 1)).body.present).toBe(4);
  });
});

/** A letter from an adopted resolution of this case that arrived on a day. */
async function delivered(c: { id: string }, heldOn: string, kind: string, deliveredOn: string, more: object = {}, at?: string) {
  const v = await vote((await meetingOn(heldOn, c.id)).itemId, 4, 0);
  const letter = await call<{ id: string }>('POST', `/cases/${c.id}/replies`, { kind, resolutionId: v.body.id, writtenOn: heldOn, ...more });
  expect(letter.status, JSON.stringify(letter.body)).toBe(201);
  const d = await call('PUT', `/replies/${letter.body.id}/delivery`, { deliveredOn, deliveredTo: 'Personalbüro', proof: 'email_answer', ...(at && { deliveredAt: at }) });
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  return { resolutionId: v.body.id, replyId: letter.body.id, now: async () => (await call('GET', `/cases/${c.id}`)).body };
}
const OBJECTION = { grounds: [3], reasons: 'Es gibt einen anderen Arbeitsplatz.' };

describe('F4: a letter another member took', () => {
  beforeEach(() => start('2027-02-16'));

  it('has a last day only once it is known whether that member could take it', async () => {
    const c = await add({ kind: 'dismissal_ordinary', receivedOn: '2027-02-08', receivedBy: 'other', reachedChairOn: '2027-02-10', documents: 'complete' });
    expect(c).toMatchObject({ receiverEntitled: null, nextStep: 'complete_facts', periods: [{ missing: ['receiver_entitled'], endsOn: null, actBy: '2027-02-15' }] });
    const { now } = await delivered(c, '2027-02-16', 'objection', '2027-02-16', OBJECTION);
    expect(await now()).toMatchObject({ group: 'clear_up', periods: [{ state: 'answered_unclear' }] });
    const entitled = async (v: boolean | null) => (await call('PATCH', `/cases/${c.id}`, { receiverEntitled: v })).body;
    expect(await entitled(false)).toMatchObject({ group: 'done', periods: [{ endsOn: '2027-02-17', actBy: '2027-02-15', state: 'answered' }] });
    // Yes: the first receipt counts, and the later day for the chair goes with it.
    expect(await entitled(true)).toMatchObject({ reachedChairOn: null, group: 'clear_up', periods: [{ missing: [], endsOn: '2027-02-15', state: 'answered_late' }] });
    expect((await call('PATCH', `/cases/${c.id}`, { receivedBy: 'chair' })).body.receiverEntitled).toBeNull();
    expect((await call('PATCH', `/cases/${c.id}`, { receiverEntitled: true })).status).toBe(422);
  });
});

describe('F5: an answer on the last day', () => {
  beforeEach(() => start('2027-03-22'));

  it.each([[undefined, true], ['10:30', false], ['19:30', true]])('delivered at %s: mentions the office hours = %s', async (at, note) => {
    const c = await add({ ...complete, kind: 'hiring', receivedOn: '2027-03-15' });
    const { now } = await delivered(c, '2027-03-22', 'refuse', '2027-03-22', { grounds: [5], reasons: 'Nicht ausgeschrieben.' }, at);
    expect((await now()).periods[0]).toMatchObject({ endsOn: '2027-03-22', state: 'answered', officeHours: note });
  });
});

describe('F6: an extraordinary dismissal with a run-out period', () => {
  it('has one week and takes an objection', async () => {
    await start('2027-01-15');
    const c = await add({ ...complete, kind: 'dismissal_run_out', receivedOn: '2027-01-11' });
    expect(c.periods).toMatchObject([{ key: 'week', endsOn: '2027-01-18', atOnce: false, word: { word: 'yes' } }]);
    const { now } = await delivered(c, '2027-01-15', 'objection', '2027-01-15', OBJECTION);
    expect(await now()).toMatchObject({ group: 'done', nextStep: 'close' });
  });
});

describe('F7: an extension the employer agreed to', () => {
  beforeEach(() => start('2027-02-18'));
  const EXTENDED = { extendedTo: '2027-02-19', extendedOn: '2027-02-11', extensionNote: 'E-Mail der Personalleitung' };

  it('moves the last day of a dismissal too', async () => {
    const c = await add({ ...complete, kind: 'dismissal_ordinary', receivedOn: '2027-02-08' });
    expect(c.periods[0]).toMatchObject({ endsOn: '2027-02-15', state: 'passed' });
    const r = await call('PATCH', `/cases/${c.id}`, EXTENDED);
    expect(r.body.periods[0]).toMatchObject({ endsOn: '2027-02-19', actBy: '2027-02-19', state: 'running' });
    const { now } = await delivered(c, '2027-02-18', 'objection', '2027-02-18', OBJECTION);
    expect((await now()).periods[0]!.state).toBe('answered');
  });

  it('while a provisional measure exists under § 99 only, and other requests have no period to extend', async () => {
    const c = await add({ ...complete, kind: 'dismissal_ordinary', receivedOn: '2027-02-08' });
    const r = await call('PATCH', `/cases/${c.id}`, { provisionalOn: '2027-02-10' });
    expect([type(r), r.body.title]).toEqual(['case-only-99', 'Eine vorläufige Maßnahme gibt es nur bei § 99 BetrVG.']);
    expect(type(await call('PATCH', `/cases/${(await add({ kind: 'other' })).id}`, EXTENDED))).toBe('case-extension');
  });
});

describe('F14: a suspension after the answer has arrived', () => {
  it('is refused with the day, and possible again once the letter is void', async () => {
    await start('2027-03-18');
    const c = await add({ ...complete, kind: 'hiring', receivedOn: '2027-03-15' });
    const { resolutionId, replyId } = await delivered(c, '2027-03-18', 'refuse', '2027-03-18', { grounds: [5], reasons: 'Nicht ausgeschrieben.' });
    const suspend = () => call('PUT', `/resolutions/${resolutionId}/suspension`, { by: 'sbv', on: '2027-03-18' });
    const r = await suspend();
    expect(type(r)).toBe('answer-arrived');
    expect(`${r.body.title} ${r.body.detail}`).toBe('Die Antwort aus diesem Beschluss ist am 18.03.2027 beim Arbeitgeber angekommen. Eine Aussetzung ändert daran nichts mehr.');
    await call('POST', `/replies/${replyId}/void`, { reason: 'An die falsche Stelle' });
    expect((await suspend()).status).toBe(200);
  });
});

describe('migration 1004', () => {
  it('leaves the facts of older cases open instead of guessing them', async () => {
    await start('2027-02-16');
    const id = await o.addCase(9, '2027-02-08', { kind: 'dismissal_ordinary', received_by: 'other', reached_chair_on: '2027-02-10' });
    const { rows: [r] } = await sql<{ receiver_entitled: boolean | null }>`select receiver_entitled from council_case where id = ${id}`.execute(db);
    expect(r!.receiver_entitled).toBeNull();
  });
});

