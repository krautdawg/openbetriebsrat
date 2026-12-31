import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CaseDetail, CaseRow } from '../../../src/shared/br/cases.ts';
import { extensions } from '../../../src/server/extensions.ts';
import { testApp } from '../../helpers.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil } from '../fixtures.ts';
import { clock, openMeeting, vote } from './setup.ts';

/** Requests from the entry to the closing, on Monday 22 March 2027 (design section 8, lines 1, 6 and 11). */
const ctx = await testApp();
const { db } = ctx;
const day = await clock(db);
let o: ExampleCouncil, chair: ReturnType<ExampleCouncil['as']>, member: typeof chair;
beforeAll(async () => {
  await day.set('2027-03-22');
  o = await exampleCouncil(ctx);
  chair = o.as('chair');
  member = o.as('member');
});
afterAll(async () => { await day.restore(); await ctx.close(); });

const file = (url: string, name = 'Schreiben Beispielfrau.pdf') => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie: o.cookies.member, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), 'x-file-type': 'application/pdf' }, payload: Buffer.from('%PDF-1.4 Beispiel') });
const base = { receivedBy: 'chair', documents: 'complete' };
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1);
const add = async (body: object) => { const r = await member.post('/cases', body); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body as CaseDetail; };
const log = (id: string) => db.selectFrom('audit_event').selectAll().where('entity_id', '=', id).orderBy('id').execute();

describe('line 1: ten requests', () => {
  const F: Record<string, string> = {};
  it('are entered in the short form and stand in the order of the example', async () => {
    const bodies: [string, object][] = [
      ['F1', { ...base, kind: 'hiring', receivedOn: '2027-03-15', receivedAt: '10:15' }], ['F2', { ...base, kind: 'transfer', receivedOn: '2027-03-19' }], ['F3', { ...base, kind: 'dismissal_ordinary', receivedOn: '2027-03-18', receivedAt: '19:40' }],
      ['F4', { ...base, kind: 'dismissal_extraordinary', receivedOn: '2027-03-18' }], ['F5', { ...base, kind: 'hiring', receivedOn: '2027-03-16', documents: 'incomplete' }], ['F6', { ...base, kind: 'regrading', receivedBy: null }],
      ['F7', { ...base, kind: 'hiring', receivedOn: '2027-03-10' }], ['F8', { ...base, kind: 'grading', receivedOn: '2027-03-09' }], ['F9', { ...base, kind: 'dismissal_unknown', receivedOn: '2027-03-17' }], ['F10', { ...base, kind: 'transfer', receivedOn: '2027-03-10' }],
    ];
    for (const [name, body] of bodies) F[name] = (await add({ ...body, person: { firstName: 'Anna', lastName: `Muster-${name}` } })).id;
    await db.insertInto('case_reply').values([
      { organization_id: o.organizationId, case_id: F.F7!, kind: 'consent', import_id: (await run()).id, written_on: '2027-03-15', delivered_on: '2027-03-16', delivered_to: 'Personalbüro', proof: 'witness', proof_note: 'Lena war dabei' },
      { organization_id: o.organizationId, case_id: F.F10!, kind: 'consent', import_id: (await run()).id, written_on: '2027-03-15' },
    ]).execute();
    const { body } = await member.get('/cases?open=true');
    const mine = (body.items as CaseRow[]).filter((r) => Object.values(F).includes(r.id));
    const name = (r: CaseRow) => Object.keys(F).find((k) => F[k] === r.id)!;
    expect(mine.map(name)).toEqual(['F6', 'F8', 'F10', 'F4', 'F9', 'F1', 'F5', 'F3', 'F2', 'F7']);
    expect(Object.fromEntries(mine.map((r) => [name(r), [r.group, r.periods[0]!.endsOn, r.periods[0]!.actBy, r.nextStep]]))).toEqual({
      F1: ['today', '2027-03-22', '2027-03-22', 'put_on_agenda'], F2: ['coming', '2027-03-30', '2027-03-30', 'put_on_agenda'], F3: ['coming', '2027-03-25', '2027-03-25', 'put_on_agenda'], F4: ['today', '2027-03-22', '2027-03-22', 'put_on_agenda'],
      F5: ['coming', null, '2027-03-23', 'ask_documents'], F6: ['clear_up', null, null, 'complete_facts'], F7: ['done', '2027-03-17', '2027-03-17', 'close'], F8: ['clear_up', '2027-03-16', '2027-03-16', 'close'],
      F9: ['today', null, '2027-03-22', 'complete_facts'], F10: ['clear_up', '2027-03-17', '2027-03-17', 'enter_delivery'],
    });
    expect(mine[0]!.initials).toBe('A. M.');
    expect(JSON.stringify(body)).not.toMatch(/Muster-|Anna/);
    // The moved day stands beside the plain one, the late hour is a note and never another day.
    expect(mine.find((r) => name(r) === 'F2')!.periods[0]).toMatchObject({ plainEndsOn: '2027-03-26', endsOn: '2027-03-30' });
    expect(mine.find((r) => name(r) === 'F3')!.periods[0]).toMatchObject({ lateReceipt: true, endsOn: '2027-03-25' });
    // The last day of an unclear case is never claimed.
    expect(mine.filter((r) => r.periods[0]!.missing.length && r.periods[0]!.endsOn)).toEqual([]);
  });
  const run = async () => (await db.selectFrom('import_run').select('id').executeTakeFirst()) ?? db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'cases', file_name: 'x.csv', rows_encrypted: 'x' }).returning('id').executeTakeFirstOrThrow();

  it('come in pages without a gap, by group and by kind', async () => {
    const all = (await member.get('/cases?open=true')).body.items as CaseRow[];
    const seen: string[] = [];
    for (let next: string | null = ''; next !== null;) {
      const { body } = await member.get(`/cases?open=true&limit=5${next && `&cursor=${next}`}`);
      seen.push(...body.items.map((r: CaseRow) => r.id));
      next = body.next;
    }
    expect(seen).toEqual(all.map((r) => r.id));
    expect((await member.get('/cases?group=today')).body.items.every((r: CaseRow) => r.group === 'today')).toBe(true);
    expect((await member.get('/cases?kind=grading')).body.items.map((r: CaseRow) => r.id)).toEqual([F.F8]);
  });

  it('are found by name, and the log keeps no word of the search', async () => {
    const found = await member.post('/cases/search', { name: 'muster-f4 anna' });
    expect(found.body.map((r: CaseRow) => r.id)).toEqual([F.F4]);
    expect((await member.post('/cases/search', { name: '%_' })).body).toEqual([]);
    const events = await db.selectFrom('audit_event').selectAll().where('action', '=', 'case.searched').execute();
    expect(events).toHaveLength(2);
    expect(JSON.stringify(events)).not.toMatch(/muster-f4/i);
  });
});

describe('a case', () => {
  it('needs nothing but its kind, asks for the rest, and takes the answers one by one', async () => {
    let c = await add({ kind: 'dismissal_ordinary' });
    expect(c).toMatchObject({ person: null, nextStep: 'complete_facts', group: 'clear_up', today: '2027-03-22' });
    expect(c.number).toMatch(/^2027\/\d{3}$/);
    expect(c.periods[0]).toMatchObject({ missing: ['receipt', 'receiver', 'documents'], endsOn: null, actBy: null });
    const patch = async (body: object) => { const r = await member.patch(`/cases/${c.id}`, body); expect(r.status, JSON.stringify(r.body)).toBe(200); c = r.body; };
    await patch({ receivedOn: '2027-03-17', receivedBy: 'deputy' });
    expect(c.periods[0]).toMatchObject({ missing: ['chair_prevented', 'documents'], endsOn: null, actBy: '2027-03-24' });
    await patch({ chairPrevented: false });
    expect(c.periods[0]!.missing).toContain('receiver_entitled');
    await patch({ receiverEntitled: false });
    expect(c.periods[0]!.missing).toContain('reached_chair');
    await patch({ reachedChairOn: '2027-03-18', documents: 'complete' });
    expect(c.periods[0]).toMatchObject({ missing: [], endsOn: '2027-03-25', actBy: '2027-03-24' });
    // The chair received it after all: what was only true of the deputy goes with it.
    await patch({ receivedBy: 'chair' });
    expect(c).toMatchObject({ chairPrevented: null, receiverEntitled: null, reachedChairOn: null });
    expect(c.periods[0]!.endsOn).toBe('2027-03-24');
    expect((await member.patch(`/cases/${c.id}`, { receivedOn: '2027-03-23' })).body.errors[0].field).toBe('receivedOn');
    expect((await member.patch(`/cases/${c.id}`, { chairPrevented: true })).status).toBe(422);
  });

  it('is saved only over the version that was read', async () => {
    const c = await add({ kind: 'hiring' });
    const call = (headers: Record<string, string>) => ctx.app.inject({ method: 'PATCH', url: `/api/v1/cases/${c.id}`, headers: { cookie: o.cookies.member, ...headers }, payload: { department: 'Versand' } });
    expect((await call({})).statusCode).toBe(428);
    const ok = await call({ 'if-match': `"${c.version}"` });
    expect([ok.statusCode, ok.headers.etag]).toEqual([200, `"${ok.json().version}"`]);
    expect((await call({ 'if-match': `"${c.version}"` })).statusCode).toBe(412);
  });

  it('logs who looked and what changed, never a name, a reason or a note', async () => {
    const c = await add({ kind: 'hiring', person: { firstName: EMPLOYEE.first, lastName: EMPLOYEE.last }, department: 'Geheimlabor', note: 'streng vertraulich' });
    expect(c.person!.id).toBe(o.employeeId);
    await o.as('deputy').get(`/cases/${c.id}`);
    await member.patch(`/cases/${c.id}`, { note: 'noch vertraulicher', department: 'Dachkammer', holdReason: 'Klage anhängig' });
    const events = await log(c.id);
    expect(events.map((e) => e.action)).toEqual(['council_case.created', 'case.viewed', 'case.viewed', 'council_case.updated']);
    expect(Object.keys(events.at(-1)!.diff as object).sort()).toEqual(['department', 'hold_reason', 'note_encrypted']);
    expect(JSON.stringify(events)).not.toMatch(/Beispielfrau|vertraulich|Geheimlabor|Dachkammer|Klage/);
    expect((await member.get(`/cases/${c.id}`)).body.readers.map((r: { name: string }) => r.name)).toEqual(['Lena Muster', 'Käthe Muster']);
    const stored = await db.selectFrom('council_case').selectAll().where('id', '=', c.id).executeTakeFirstOrThrow();
    expect(stored.note_encrypted).not.toContain('vertraulich');
  });

  it('asks the quota before a new number is given', async () => {
    const asked: string[] = [];
    extensions.push({ limits: { assertCanAdd: async ({ what }: { what: string }) => { asked.push(what); } } } as never);
    try { await add({ kind: 'other' }); } finally { extensions.pop(); }
    expect(asked).toEqual(['case']);
  });

  it('knows papers that came late, an extension and a provisional measure', async () => {
    const c = await add({ ...base, kind: 'hiring', receivedOn: '2027-03-16', documents: 'incomplete' });
    const patch = async (body: object) => (await member.patch(`/cases/${c.id}`, body)).body as CaseDetail;
    expect((await patch({ documents: 'complete', completedOn: '2027-03-19' })).periods[0]).toMatchObject({ missing: ['asked_in_time'], endsOn: null, actBy: '2027-03-23' });
    const asked = await member.post(`/cases/${c.id}/replies`, { kind: 'ask_documents', writtenOn: '2027-03-17' });
    await ctx.app.inject({ method: 'PUT', url: `/api/v1/replies/${asked.body.id}/delivery`, headers: { cookie: o.cookies.member, 'if-match': '*' }, payload: { deliveredOn: '2027-03-17', deliveredTo: 'Personalbüro', proof: 'email_answer' } });
    expect((await patch({ provisionalOn: '2027-03-19' }))).toMatchObject({ urgencyOpen: true, group: 'today', nextStep: 'dispute_urgency', periods: [{ endsOn: '2027-03-30', plainEndsOn: '2027-03-26' }] });
    expect((await patch({ extendedTo: '2027-04-09' }) as unknown as { type: string }).type).toMatch(/case-extension$/);
    expect((await patch({ extendedTo: '2027-04-09', extendedOn: '2027-03-22', extensionNote: 'E-Mail der Personalleitung' })).periods[0]).toMatchObject({ endsOn: '2027-04-09', actBy: '2027-04-09' });
    // Another kind: § 100 no longer applies, its day goes. An extension stays where there is a period.
    expect(await patch({ kind: 'dismissal_ordinary' })).toMatchObject({ provisionalOn: null, extendedTo: '2027-04-09' });
    expect(await patch({ kind: 'other' })).toMatchObject({ extendedTo: null, extendedOn: null, extensionNote: null });
  });

  it('says that § 99 may not apply with twenty voters and fewer, and takes the case all the same', async () => {
    await db.updateTable('council_settings').set({ over_twenty: false }).execute();
    try {
      expect((await add({ kind: 'hiring' })).smallCompany).toBe(true);
      expect((await add({ kind: 'dismissal_ordinary' })).smallCompany).toBe(false);
    } finally { await db.updateTable('council_settings').set({ over_twenty: true }).execute(); }
  });

  it('keeps files under its own roof', async () => {
    const c = await add({ kind: 'hiring' });
    const up = await file(`/cases/${c.id}/files?kind=request&employerSecret=true`);
    expect(up.json()).toMatchObject({ kind: 'request', employerSecret: true, fileName: 'Schreiben Beispielfrau.pdf', mimeType: 'application/pdf' });
    const url = `/cases/${c.id}/files/${up.json().id}`;
    expect((await member.get(url)).body).toContain('%PDF');
    expect((await member.get(`/cases/${o.caseId}/files/${up.json().id}`)).status).toBe(404);
    expect((await member.get(`/files/${up.json().id}/content`)).status).toBe(404);
    expect((await member.get(`/cases/${c.id}`)).body.files).toHaveLength(1);
    expect((await member.del(url)).status).toBe(204);
    expect((await member.get(url)).status).toBe(404);
    const events = await log(c.id);
    expect(events.filter((e) => /file/.test(JSON.stringify([e.action, e.diff]))).map((e) => e.action)).toEqual(['council_case.file_added', 'case.viewed', 'council_case.file_deleted', 'case.viewed']);
    expect(JSON.stringify(events)).not.toContain('Beispielfrau');
  });
});

describe('lines 6 and 11: answers', () => {
  let adopted: string, rejected: string;
  const answer = (caseId: string, body: object) => member.post(`/cases/${caseId}/replies`, body);
  const deliver = (id: string, body: object = {}, ifMatch = '*') => ctx.app.inject({ method: 'PUT', url: `/api/v1/replies/${id}/delivery`, headers: { cookie: o.cookies.member, 'if-match': ifMatch }, payload: { deliveredOn: '2027-03-22', deliveredAt: '15:40', deliveredTo: 'Frau Beispiel, Personalbüro', proof: 'receipt_signed', ...body } });
  const refuse = () => ({ kind: 'refuse', resolutionId: adopted, grounds: [3, 1, 3], reasons: 'Die Stelle war nicht ausgeschrieben.' });
  let position = 40;
  /** A case with an adopted resolution of its own, past the rules of a meeting, which tests/br/session covers. */
  async function resolved(body: object) {
    const c = await add({ ...base, receivedOn: '2027-03-19', ...body });
    const item = await db.insertInto('agenda_item').values({ organization_id: o.organizationId, meeting_id: o.meetingId, position: ++position, title: `Vorgang ${c.number}`, goal: 'resolution', case_id: c.id, announced_at: new Date() }).returning('id').executeTakeFirstOrThrow();
    return { id: c.id, resolutionId: await vote(db, o, item.id, 4, 0) };
  }
  beforeAll(async () => {
    await member.patch(`/cases/${o.caseId}`, { receivedOn: '2027-03-15' });
    await openMeeting(db, o);
    adopted = await vote(db, o, o.items.hiring, 3, 1);
    rejected = await vote(db, o, o.items.other, 1, 3);
  });

  it('come only from an adopted resolution on this very case, with a ground of the statute', async () => {
    expect((await member.get(`/cases/${o.caseId}`)).body).toMatchObject({ nextStep: 'write_reply', resolutions: [{ adopted: true, heldOn: '2027-03-22' }], group: 'today' });
    for (const [body, why] of [
      [{ ...refuse(), resolutionId: undefined }, 'reply-resolution'], [{ ...refuse(), resolutionId: rejected }, 'reply-resolution-fits'], [{ ...refuse(), grounds: [] }, 'reply-grounds'], [{ ...refuse(), reasons: null }, 'reply-reasons'],
      [{ ...refuse(), kind: 'objection' }, 'reply-kind'], [{ ...refuse(), covers: 'week' }, 'reply-covers'], [{ ...refuse(), writtenOn: '2027-03-21' }, 'validation'],
    ] as const) expect(type(await answer(o.caseId, body)), why).toBe(why);
    expect(type(await answer(o.otherCase, refuse()))).toBe('reply-resolution-fits');
  });

  it('count only once their arrival is entered', async () => {
    const r = await answer(o.caseId, refuse());
    expect(r.body).toMatchObject({ kind: 'refuse', grounds: [1, 3], writtenOn: '2027-03-22', delivery: null });
    let c = (await member.get(`/cases/${o.caseId}`)).body as CaseDetail;
    expect(c).toMatchObject({ nextStep: 'enter_delivery', group: 'today', periods: [{ state: 'last_day', answeredOn: null, word: { word: 'yes', voice: 'silent' } }] });
    expect(type(await member.post(`/cases/${o.caseId}/close`, { as: 'answered' }))).toBe('delivery-missing');
    expect(type(await member.post(`/cases/${o.caseId}/close`, { as: 'passed', reason: 'vorbei' }))).toBe('still-running');
    expect((await member.post(`/cases/${o.caseId}/close`, { as: 'withdrawn' })).body.errors[0].field).toBe('reason');
    expect((await deliver(r.body.id, { deliveredOn: '2027-03-21' })).json().errors[0].field).toBe('deliveredOn');
    expect((await deliver(r.body.id, { deliveredOn: '2027-03-23' })).json().type).toMatch(/delivery-future$/);
    expect((await deliver(r.body.id, { proof: 'other' })).json().errors[0].field).toBe('proofNote');
    // Two people at once: the second one learns that it is done.
    const both = await Promise.all([deliver(r.body.id, {}, `"${r.body.version}"`), deliver(r.body.id, {}, `"${r.body.version}"`)]);
    expect(both.map((x) => x.statusCode).sort()).toEqual([200, 412]);
    expect(both.find((x) => x.statusCode === 200)!.json().delivery).toEqual({ on: '2027-03-22', at: '15:40', to: 'Frau Beispiel, Personalbüro', proof: 'receipt_signed', note: null });
    c = (await member.get(`/cases/${o.caseId}`)).body;
    expect(c).toMatchObject({ nextStep: 'close', group: 'done', periods: [{ state: 'answered', answeredOn: '2027-03-22', endsOn: '2027-03-22', word: { word: 'no', voice: 'own' } }] });
    expect(type(await member.patch(`/replies/${r.body.id}`, { reasons: 'anders' }))).toBe('reply-delivered');
    expect((await file(`/replies/${r.body.id}/files`)).statusCode).toBe(201);
    expect(JSON.stringify(await log(r.body.id))).not.toMatch(/ausgeschrieben|Beispiel/);
  });

  it('close the case with its calculation, and the chair opens it again with a reason', async () => {
    const closed = await member.post(`/cases/${o.caseId}/close`, { as: 'answered' });
    expect(closed.body).toMatchObject({ closedOn: '2027-03-22', closedAs: 'answered', nextStep: 'none', group: 'done' });
    // The holidays of another state change nothing about what is closed.
    const { calculation } = await db.selectFrom('council_case').select('calculation').where('id', '=', o.caseId).executeTakeFirstOrThrow();
    expect(JSON.stringify(calculation)).not.toMatch(/Beispiel|ausgeschrieben/);
    await day.set('2027-06-01');
    expect((await member.get(`/cases/${o.caseId}`)).body.periods).toEqual(closed.body.periods);
    await day.set('2027-03-22');
    for (const [r, why] of [[await member.patch(`/cases/${o.caseId}`, { department: 'x' }), 'case-closed'], [await answer(o.caseId, { kind: 'ask_documents' }), 'case-closed'], [await member.post(`/cases/${o.caseId}/close`, { as: 'answered' }), 'case-closed'], [await member.post(`/cases/${o.caseId}/reopen`, { reason: 'Irrtum' }), 'forbidden']] as const) expect(type(r)).toBe(why);
    expect((await file(`/cases/${o.caseId}/files`)).statusCode).toBe(409);
    expect((await member.patch(`/cases/${o.caseId}`, { dismissedOn: '2027-03-20', holdReason: 'Klage' })).body).toMatchObject({ dismissedOn: '2027-03-20', holdReason: 'Klage', closedAs: 'answered' });
    const again = await chair.post(`/cases/${o.caseId}/reopen`, { reason: 'Falsch abgelegt' });
    expect(again.body).toMatchObject({ closedOn: null, closedAs: null, closedReason: null });
    expect(again.body.note).toMatch(/\nWieder geöffnet am 22\.03\.2027: Falsch abgelegt$/);
    expect(JSON.stringify(await log(o.caseId))).not.toContain('Falsch abgelegt');
    expect(type(await chair.post(`/cases/${o.caseId}/reopen`, { reason: 'noch einmal' }))).toBe('case-open');
  });

  it('are declared void with a reason, and the period runs as if they had never been', async () => {
    const [r] = ((await member.get(`/cases/${o.caseId}`)).body as CaseDetail).replies;
    expect((await member.post(`/replies/${r!.id}/void`, { reason: 'An die falsche Stelle' })).body.voided.reason).toBe('An die falsche Stelle');
    expect((await member.get(`/cases/${o.caseId}`)).body).toMatchObject({ nextStep: 'write_reply', group: 'today', periods: [{ state: 'last_day', answeredOn: null }] });
    expect((await member.get(`/replies/${r!.id}/letter.pdf`)).status).toBe(409);
    expect(type(await member.post(`/replies/${r!.id}/void`, { reason: 'noch einmal' }))).toBe('reply-void');
  });

  it('under § 103 a refusal names no ground of § 99', async () => {
    const c = await resolved({ kind: 'protected_person' });
    expect(type(await answer(c.id, { kind: 'refuse', resolutionId: c.resolutionId, grounds: [1], reasons: 'Nein.' }))).toBe('reply-grounds');
    expect((await answer(c.id, { kind: 'refuse', resolutionId: c.resolutionId, reasons: 'Nein.' })).status).toBe(201);
    expect((await member.get(`/cases/${c.id}`)).body.periods[0]).toMatchObject({ word: null, endsOn: null, actBy: '2027-03-22' });
  });

  it('a statement to the Agentur für Arbeit is a letter of its own and no answer to the employer', async () => {
    const c = await resolved({ kind: 'other', dueOn: '2027-04-02', dueSetBy: 'Personalleitung' });
    const agency = await answer(c.id, { kind: 'statement', resolutionId: c.resolutionId, reasons: 'Wir haben beraten.', addressedTo: 'Agentur für Arbeit Musterstadt' });
    expect((await deliver(agency.body.id)).statusCode).toBe(200);
    expect((await member.get(`/cases/${c.id}`)).body).toMatchObject({ group: 'coming', nextStep: 'write_reply', periods: [{ key: 'set', endsOn: '2027-04-02', answeredOn: null }] });
    expect(type(await member.post(`/cases/${c.id}/close`, { as: 'answered' }))).toBe('delivery-missing');
    const employer = await answer(c.id, { kind: 'statement', resolutionId: c.resolutionId, reasons: 'Wir haben beraten.' });
    await deliver(employer.body.id);
    expect((await member.post(`/cases/${c.id}/close`, { as: 'answered' })).status).toBe(200);
  });

  it('a dismissal without notice and with notice is answered only when both periods have their letter', async () => {
    const c = await resolved({ kind: 'dismissal_both' });
    expect(type(await answer(c.id, { kind: 'objection', resolutionId: c.resolutionId, grounds: [3], reasons: 'Es gibt einen anderen Platz.' }))).toBe('reply-covers');
    const week = await answer(c.id, { kind: 'objection', covers: 'week', resolutionId: c.resolutionId, grounds: [3], reasons: 'Es gibt einen anderen Platz.' });
    await deliver(week.body.id);
    expect((await member.get(`/cases/${c.id}`)).body).toMatchObject({ nextStep: 'write_reply', periods: [{ key: 'three_days', answeredOn: null }, { key: 'week', answeredOn: '2027-03-22' }] });
    expect(type(await member.post(`/cases/${c.id}/close`, { as: 'answered' }))).toBe('delivery-missing');
    await deliver((await answer(c.id, { kind: 'concerns', covers: 'three_days', resolutionId: c.resolutionId, reasons: 'Es fehlt ein wichtiger Grund.' })).body.id);
    expect((await member.post(`/cases/${c.id}/close`, { as: 'answered' })).body.closedAs).toBe('answered');
  });

  it('close no case behind a provisional measure nobody disputed, unless somebody says why', async () => {
    const c = await resolved({ kind: 'hiring' });
    await member.patch(`/cases/${c.id}`, { provisionalOn: '2027-03-22' });
    await deliver((await answer(c.id, { ...refuse(), resolutionId: c.resolutionId })).body.id);
    expect((await member.get(`/cases/${c.id}`)).body).toMatchObject({ nextStep: 'dispute_urgency', group: 'today', urgencyOpen: true });
    expect((await member.post(`/cases/${c.id}/close`, { as: 'answered' })).body.errors[0].field).toBe('reason');
    expect((await member.post(`/cases/${c.id}/close`, { as: 'answered', reason: 'Die Eile ist unstrittig' })).body.closedAs).toBe('answered');
  });

  it('after a suspension the second vote counts', async () => {
    const c = await resolved({ kind: 'hiring' });
    const letter = (await answer(c.id, { ...refuse(), resolutionId: c.resolutionId })).body.id as string;
    const sends = async () => [type(await member.get(`/replies/${letter}/letter.pdf`)), (await deliver(letter)).json().type.split('/').at(-1)];
    await db.updateTable('resolution').set({ suspended_by: 'sbv', suspended_on: '2027-03-22' }).where('id', '=', c.resolutionId).execute();
    expect((await member.get(`/cases/${c.id}`)).body).toMatchObject({ nextStep: 'enter_delivery', resolutions: [{ suspendedOn: '2027-03-22', restsUntil: '2027-03-29', replaced: false }], periods: [{ endsOn: '2027-03-30' }] });
    // The week of the request goes on for a day after the rest: the letter waits. Were it over within the rest, the council would decide.
    expect(await sends()).toEqual(['resolution-rests', 'resolution-rests']);
    await db.updateTable('council_case').set({ received_on: '2027-03-18' }).where('id', '=', c.id).execute();
    expect((await member.get(`/replies/${letter}/letter.pdf`)).status).toBe(200);
    await db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      const { item_id, ...old } = await tx.selectFrom('resolution').selectAll().where('id', '=', c.resolutionId).executeTakeFirstOrThrow();
      const item = await tx.insertInto('agenda_item').values({ organization_id: o.organizationId, meeting_id: o.meetingId, position: 39, title: 'Neue Abstimmung', goal: 'resolution', case_id: (await tx.selectFrom('agenda_item').select('case_id').where('id', '=', item_id).executeTakeFirstOrThrow()).case_id }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('resolution').values({ ...old, id: undefined, item_id: item.id, resolution_no: 90, votes_yes: 2, votes_no: 5, adopted: false, confirms_id: c.resolutionId, suspended_by: null, suspended_on: null }).execute();
    });
    expect((await member.get(`/cases/${c.id}`)).body).toMatchObject({ resolutions: [{ adopted: true, replaced: true }, { adopted: false }], nextStep: 'put_on_agenda' });
    expect(type(await answer(c.id, { ...refuse(), resolutionId: c.resolutionId }))).toBe('resolution-replaced');
    expect(await sends()).toEqual(['resolution-replaced', 'resolution-replaced']);
  });
});

describe('the calculation without a case', () => {
  it('answers with the periods, their source and the reading day, and stores nothing', async () => {
    const count = () => db.selectFrom('council_case').select((e) => e.fn.countAll<string>().as('n')).executeTakeFirstOrThrow();
    const before = await count();
    const at = async (land: string) => (await member.get(`/deadline-calculation?kind=hiring&receivedOn=2027-05-20&receivedBy=chair&documents=complete&land=${land}`)).body;
    expect(await at('NW')).toMatchObject({ land: 'NW', today: '2027-03-22', periods: [{ endsOn: '2027-05-28', plainEndsOn: '2027-05-27', state: 'running' }] });
    expect((await at('BE')).periods[0].endsOn).toBe('2027-05-27');
    expect((await at('BE')).holidaySource).toMatch(/^https:\/\/gesetze\.berlin\.de/);
    expect((await member.get('/deadline-calculation?kind=hiring&receivedOn=2027-05-20')).body.periods[0]).toMatchObject({ endsOn: null, missing: ['receiver', 'documents'], actBy: '2027-05-28' });
    expect(await count()).toEqual(before);
  });

  it('names paragraph, address and reading day of each period', async () => {
    const { body } = await member.get('/statute-references');
    expect(body).toHaveLength(5);
    for (const s of body) expect(s).toMatchObject({ url: expect.stringMatching(/^https:\/\/www\.gesetze-im-internet\.de\/betrvg\/__\d+\.html$/), readOn: '2026-12-29', paragraph: expect.stringMatching(/BetrVG$/) });
  });
});
