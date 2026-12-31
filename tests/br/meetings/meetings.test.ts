import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeetingDetail } from '../../../src/shared/br/meetings.ts';
import type { StandInProposal } from '../../../src/shared/br/standIn.ts';
import { addDays } from '../../../src/shared/dates.ts';
import { addCaseToMeeting } from '../../../src/server/br/meetings.ts';
import { config } from '../../../src/server/config.ts';
import { encrypt } from '../../../src/server/crypto.ts';
import { setMailer } from '../../../src/server/mail/transport.ts';
import type { Actor } from '../../../src/server/policy.ts';
import { client, reset, testApp } from '../../helpers.ts';
import { checkMail, type Mail } from '../../mail-check.ts';
import { agentTokens, EMPLOYEE, exampleCouncil, type ExampleCouncil, moveMeeting } from '../fixtures.ts';

/** The rule of who is next belongs to l2; here it only has to be asked with the right facts and obeyed. */
const proposal = vi.hoisted(() => ({ asked: [] as unknown[], answer: { candidate: null, byHand: null, passedOver: [] } as unknown }));
vi.mock('../../../src/server/br/standIn.ts', () => ({ proposeStandIn: async (_db: unknown, _org: string, q: unknown) => (proposal.asked.push(q), proposal.answer) }));
const propose = (p: Partial<StandInProposal>) => { proposal.asked.length = 0; proposal.answer = { candidate: null, byHand: null, passedOver: [], ...p }; };

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-meetings-'));
const ctx = await testApp();
const { db, app } = ctx;
afterAll(() => { setMailer(null); return ctx.close(); });

let o: ExampleCouncil, day: string, sent: Mail[], refuse: string[];
beforeEach(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
  day = addDays(o.today, 14);
  sent = [];
  refuse = [];
  setMailer({ sendMail: async (m: Mail) => { if (refuse.includes(m.to)) throw new Error('550'); sent.push(m); return {}; } } as never);
});

const chair = () => o.as('chair');
const newMeeting = async (body: object = {}): Promise<MeetingDetail> => {
  const r = await chair().post('/meetings', { heldOn: day, startsAt: '13:00', place: 'BR-Büro', ...body });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body;
};
const item = async (meetingId: string, body: object = {}) => (await chair().post(`/meetings/${meetingId}/items`, { title: 'Pausenraum', goal: 'information', ...body })).body as { id: string; position: number; version: string };
const invite = (id: string, body: object = {}) => chair().post(`/meetings/${id}/invitation`, body);
const load = async (id: string, who: Parameters<ExampleCouncil['as']>[0] = 'chair') => (await o.as(who).get(`/meetings/${id}`)).body as MeetingDetail;
const gaps = async (id: string) => ((await chair().get(`/meetings/${id}/checks`)).body.gaps as { key: string }[]).map((g) => g.key);
const seat = (m: MeetingDetail, who: string) => m.participants!.find((p) => p.name === `${who} Muster`)!;
/** Another person of the council without an account. */
async function person(name: string, kind: 'member' | 'substitute' | 'jav', values: object = {}, email: string | null = null) {
  const p = await db.insertInto('person').values({ organization_id: o.organizationId, first_name: name, last_name: 'Muster', email }).returning('id').executeTakeFirstOrThrow();
  return (await db.insertInto('mandate').values({ organization_id: o.organizationId, term_id: o.termId, person_id: p.id, kind, starts_on: '2026-05-01', ...values }).returning('id').executeTakeFirstOrThrow()).id;
}
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1);

describe('a meeting before the invitation', () => {
  it('starts with every member, the SBV and a copied agenda without cases and wording', async () => {
    const m = await newMeeting({ copyOf: o.meetingId });
    expect(m).toMatchObject({ state: 'planned', kind: 'regular', startsAt: '13:00', invitedAt: null });
    expect(m.participants!.map((p) => `${p.role} ${p.name} ${p.invitation}`).sort()).toEqual(['guest Sina Muster none', 'member Erika Mustermann none', 'member Hanno Muster none', 'member Käthe Muster none', 'member Lena Muster none']);
    expect(m.items.map((i) => i.title)).toEqual(['Pausenraum']);
    expect((await chair().get(`/agenda-items/${m.items[0]!.id}`)).body).toMatchObject({ proposal: null, caseId: null });
  });

  it('changes with If-Match, moves with its members and goes away with its papers', async () => {
    const m = await newMeeting();
    const patch = (v: string, payload: object) => app.inject({ method: 'PATCH', url: `/api/v1/meetings/${m.id}`, headers: { cookie: o.cookies.chair, 'if-match': `"${v}"` }, payload });
    expect((await patch(m.version, { place: 'Kantine' })).json()).toMatchObject({ place: 'Kantine' });
    expect((await patch(m.version, { place: 'Halle' })).statusCode).toBe(412);
    await db.updateTable('mandate').set({ ends_on: addDays(day, 1), end_reason: 'Amt niedergelegt' }).where('id', '=', o.mandates.member).execute();
    const later = (await chair().patch(`/meetings/${m.id}`, { heldOn: addDays(day, 7) })).body as MeetingDetail;
    expect(later.participants!.map((p) => p.mandateId)).not.toContain(o.mandates.member);
    const i = await item(m.id);
    const up = await app.inject({ method: 'POST', url: `/api/v1/agenda-items/${i.id}/files`, headers: { cookie: o.cookies.chair, 'content-type': 'application/octet-stream', 'x-file-name': 'plan.pdf', 'x-file-type': 'application/pdf' }, payload: Buffer.from('%PDF') });
    expect(up.statusCode).toBe(201);
    expect((await chair().del(`/meetings/${m.id}`)).status).toBe(204);
    expect(await db.selectFrom('file').select('id').where('purpose', '=', 'record').execute()).toEqual([]);
  });

  it('keeps an agenda in order: positions, a stale order, deleting in between', async () => {
    const m = await newMeeting();
    const [a, b, c] = [await item(m.id), await item(m.id, { title: 'Kantine' }), await item(m.id, { title: 'Dienstplan' })];
    const order = (ids: string[], v = '*') => app.inject({ method: 'PUT', url: `/api/v1/meetings/${m.id}/order`, headers: { cookie: o.cookies.chair, 'if-match': v }, payload: { itemIds: ids } });
    expect((await order([c.id, a.id, b.id], `"${m.version}"`)).json().map((i: { title: string }) => i.title)).toEqual(['Dienstplan', 'Pausenraum', 'Kantine']);
    expect((await order([a.id, b.id, c.id], `"${m.version}"`)).statusCode).toBe(412);
    expect(type({ body: (await order([a.id, b.id])).json() })).toBe('agenda-changed');
    expect((await chair().del(`/agenda-items/${a.id}`)).status).toBe(204);
    expect((await load(m.id)).items.map((i) => [i.position, i.title])).toEqual([[1, 'Dienstplan'], [2, 'Kantine']]);
  });

  it('allows video only with the rule of the council', async () => {
    const remote = { remoteAllowed: true, remoteUntil: addDays(day, -2) };
    expect(type(await chair().post('/meetings', { heldOn: day, startsAt: '13:00', place: 'x', ...remote }))).toBe('video-clause-missing');
    await db.updateTable('council_settings').set({ rules_adopted_on: '2026-06-01', video_clause_on: '2026-06-01' }).execute();
    const m = await newMeeting(remote);
    await item(m.id);
    expect(await gaps(m.id)).toEqual(['employer_not_told']);
    await chair().patch(`/meetings/${m.id}`, { remoteObjections: 2, employerToldOn: o.today });
    expect(await gaps(m.id)).toEqual(['too_many_objections']);
    // A council counted at four needs one objection only: the same base as for the quorum.
    await chair().patch(`/meetings/${m.id}`, { remoteObjections: 1 });
    expect(await gaps(m.id)).toEqual([]);
    await db.updateTable('council_term').set({ reduced_to: 4, reduced_reason: 'niemand rückt nach' }).where('active', '=', true).execute();
    expect(await gaps(m.id)).toEqual(['too_many_objections']);
    await db.updateTable('council_term').set({ reduced_to: null, reduced_reason: null }).where('active', '=', true).execute();
    expect((await chair().patch(`/meetings/${m.id}`, { remoteAllowed: false })).body).toMatchObject({ remoteUntil: null, remoteObjections: 0 });
  });

  it('is listed page by page, the next one first', async () => {
    for (const n of [3, 1, 2]) await newMeeting({ heldOn: addDays(day, n) });
    const first = (await chair().get(`/meetings?from=${o.today}&limit=2`)).body, second = (await chair().get(`/meetings?from=${o.today}&limit=2&cursor=${first.next}`)).body;
    expect([...first.items, ...second.items].map((m: MeetingDetail) => m.heldOn)).toEqual([o.today, addDays(day, 1), addDays(day, 2), addDays(day, 3)]);
    expect(second.next).toBeNull();
    expect((await chair().get(`/meetings?to=${addDays(day, 2)}&limit=1`)).body.items[0].heldOn).toBe(addDays(day, 2));
    expect((await chair().get('/meetings?cursor=quatsch')).status).toBe(400);
  });
});

describe('the invitation', () => {
  it.each([[false, 2], [true, 0]] as const)('mails a stranger only where the council has a server of its own (several councils: %s)', async (several, strangers) => {
    // Bodo has an address and no account, Lena was invited to hers and has not accepted.
    await person('Bodo', 'member', {}, 'bodo@example.net');
    await db.updateTable('app_user').set({ invite_token_hash: 'x', password_hash: null }).where('id', '=', o.users.member).execute();
    config.multiTenant = several;
    try {
      const m = await newMeeting();
      await item(m.id);
      expect((await invite(m.id)).body).toMatchObject({ sent: 4 + strangers, byHand: 2 - strangers, failed: 0 });
      expect(sent.filter((x) => ['bodo@example.net', 'member@example.org'].includes(x.to))).toHaveLength(strangers);
      expect([seat(await load(m.id), 'Bodo'), seat(await load(m.id), 'Lena')].map((p) => p.invitation)).toEqual(several ? ['by_hand', 'by_hand'] : ['sent', 'sent']);
    } finally { config.multiTenant = false; }
  });

  it('goes by mail with neutral titles, on paper to people without an address, and freezes the agenda', async () => {
    await person('Bodo', 'member');
    const m = await newMeeting();
    const { itemId } = await db.transaction().execute((tx) => addCaseToMeeting(tx, { kind: 'user', id: o.users.chair, userId: o.users.chair, name: 'Otto', organizationId: o.organizationId, grants: [] } as Actor, o.caseId, { meetingId: m.id }));
    await chair().patch(`/agenda-items/${itemId}`, { proposal: `Der Betriebsrat verweigert die Zustimmung zu ${EMPLOYEE.last}.` });
    expect((await invite(m.id, { byHand: [seat(m, 'Lena').id] })).body).toMatchObject({ sent: 4, byHand: 2, failed: 0, supplement: false, meeting: { state: 'invited' } });
    expect(sent.map((x) => x.to).sort()).toEqual(['absent@example.org', 'deputy@example.org', 'guest@example.org', 'otto@example.org']);
    for (const mail of sent) {
      checkMail(mail, 'de', `${config.publicUrl}/app`);
      expect(mail.text).toContain(`1. Personelle Maßnahme ${o.year}/001, § 99`);
      expect(mail.text).toContain('13:00 Uhr. Ort: BR-Büro');
      expect(mail.text).toContain(`/app/sitzungen/${m.id}`);
      expect(`${mail.subject}${mail.text}${mail.html}`).not.toContain(EMPLOYEE.last);
    }
    const after = await load(m.id);
    expect([seat(after, 'Bodo'), seat(after, 'Lena'), seat(after, 'Käthe')].map((p) => p.invitation)).toEqual(['by_hand', 'by_hand', 'sent']);

    expect(type(await chair().patch(`/agenda-items/${itemId}`, { title: 'Anders' }))).toBe('agenda-frozen');
    expect(type(await chair().del(`/agenda-items/${itemId}`))).toBe('agenda-frozen');
    expect(type(await chair().patch(`/meetings/${m.id}`, { place: 'Kantine' }))).toBe('meeting-invited');
    expect(type(await chair().del(`/meetings/${m.id}`))).toBe('meeting-invited');
    expect(type(await chair().del(`/participants/${seat(after, 'Sina').id}`))).toBe('participant-invited');
    expect((await chair().patch(`/agenda-items/${itemId}`, { proposal: 'Neuer Wortlaut' })).status).toBe(200);
    expect((await chair().patch(`/meetings/${m.id}`, { employerToldOn: o.today })).status).toBe(200);
    expect(type(await invite(m.id))).toBe('nothing-new');
    // Nothing a person typed or is called stands in the log.
    expect(JSON.stringify(await db.selectFrom('audit_event').select('diff').execute())).not.toMatch(/Beispielfrau|Neuer Wortlaut|Muster\b/);
  });

  it('is only for the chair, needs an agenda, a day ahead and no drafts', async () => {
    const m = await newMeeting();
    expect((await o.as('member').post(`/meetings/${m.id}/invitation`, {})).status).toBe(403);
    expect(type(await invite(m.id))).toBe('agenda-empty');
    const past = await newMeeting({ heldOn: addDays(o.today, -1) });
    await item(past.id);
    expect(type(await invite(past.id))).toBe('meeting-past');
  });

  it('sends a new item as a supplement, the whole agenda to somebody new, and again after a failure', async () => {
    const m = await newMeeting();
    await item(m.id);
    refuse = ['deputy@example.org'];
    expect((await invite(m.id)).body).toMatchObject({ sent: 4, failed: 1 });
    expect(seat(await load(m.id), 'Käthe').invitation).toBe('failed');
    expect(await gaps(m.id)).toContain('member_not_invited');
    refuse = [];
    sent = [];
    expect((await invite(m.id)).body).toMatchObject({ sent: 1, failed: 0, supplement: true });
    expect(sent.map((x) => [x.to, x.subject.split(':')[0]])).toEqual([['deputy@example.org', 'Einladung']]);

    await item(m.id, { title: 'Sommerfest' });
    await person('Bodo', 'member', {}, 'bodo@example.org');
    expect(await gaps(m.id)).toContain('member_not_invited');
    sent = [];
    expect((await invite(m.id)).body).toMatchObject({ sent: 6, supplement: true });
    const mail = (to: string) => sent.find((x) => x.to === to)!;
    expect(mail('deputy@example.org').subject).toMatch(/^Ergänzung/);
    expect(mail('deputy@example.org').text).toContain('2. Sommerfest');
    expect(mail('deputy@example.org').text).not.toContain('Pausenraum');
    expect(mail('bodo@example.org').text).toContain('1. Pausenraum\n2. Sommerfest');
  });

  it('writes to each person in their language', async () => {
    await db.updateTable('app_user').set({ ui_language: 'en' }).where('email', '=', 'deputy@example.org').execute();
    const m = await newMeeting();
    await item(m.id);
    await invite(m.id);
    const mail = sent.find((x) => x.to === 'deputy@example.org')!;
    checkMail(mail, 'en', `${config.publicUrl}/app`);
    expect(mail.subject).toMatch(/^Invitation: works council meeting on \d+ \w+ \d{4}$/);
  });

  it('prints day, time, place and titles, and no name of an employee', async () => {
    const res = await app.inject({ url: `/api/v1/meetings/${o.meetingId}/invitation.pdf`, headers: { cookie: o.cookies.office } });
    expect(res.headers['content-type']).toBe('application/pdf');
    const text = execFileSync('pdftotext', ['-layout', '-', '-'], { input: res.rawPayload }).toString().replace(/\s+/g, ' ');
    for (const s of ['Betriebsrat Beispielwerk', '13:00 Uhr', 'Ort: BR-Büro', `1. Personelle Maßnahme ${o.year}/001 (Beschluss)`, '3. Pausenraum']) expect(text).toContain(s);
    expect(text).not.toMatch(/Beispielfrau|OpenBetriebsrat/);
  });
});

describe('replies and stand-ins (worked example, line 4)', () => {
  it('Hanno on leave → Emil, Paul affected → Frieda for this item; afterwards everything stays', async () => {
    const paul = await person('Paul', 'member', { list_label: 'A', list_place: 4 }, 'paul@example.org');
    await db.updateTable('council_case').set({ affected_mandate_id: paul }).where('id', '=', o.otherCase).execute();
    await db.insertInto('absence').values({ organization_id: o.organizationId, mandate_id: o.mandates.absent, starts_on: day, ends_on: day, reason: 'leave' }).execute();
    const m = await newMeeting();
    await item(m.id);
    await item(m.id, { title: 'Dienstplan' });
    const { itemId } = await db.transaction().execute((tx) => addCaseToMeeting(tx, { kind: 'user', id: o.users.chair, userId: o.users.chair, name: 'Otto', organizationId: o.organizationId, grants: [] } as Actor, o.otherCase, { meetingId: m.id }));

    // The absence counts as a decline without anybody typing it again.
    const before = await load(m.id);
    expect(seat(before, 'Hanno')).toMatchObject({ reply: 'no', replyReason: 'leave', repliedAt: null });
    const checks = (await chair().get(`/meetings/${m.id}/checks`)).body;
    expect(checks.gaps.map((g: { key: string }) => g.key)).toEqual(expect.arrayContaining(['stand_in_missing', 'affected_member']));
    expect(checks.gaps.find((g: { key: string }) => g.key === 'affected_member')).toMatchObject({ itemId, participantId: seat(before, 'Paul').id });
    // Who is affected by a personnel case is not for an office without the right to cases.
    expect((await o.as('office').get(`/meetings/${m.id}/checks`)).body.gaps.find((g: { key: string }) => g.key === 'affected_member')).toEqual({ key: 'affected_member', itemId, text: 'TOP 3 betrifft ein Mitglied selbst. Für diesen Punkt ist noch kein Ersatzmitglied geladen.' });

    propose({ candidate: { mandateId: o.mandates.standIn, name: 'Emil Muster', rule: 'next_on_list' } });
    expect((await chair().get(`/participants/${seat(before, 'Hanno').id}/stand-in`)).body.candidate.name).toBe('Emil Muster');
    expect(proposal.asked).toEqual([{ mandateId: o.mandates.absent, day, meetingId: m.id, itemId: undefined }]);
    expect((await chair().post(`/participants/${seat(before, 'Hanno').id}/stand-in`, { mandateId: o.mandates.standIn })).body).toMatchObject({ role: 'stand_in', rule: 'next_on_list', ruleNote: 'Nächster Platz auf der Liste (A 5)', invitation: 'none', standsFor: seat(before, 'Hanno').id });
    propose({ candidate: { mandateId: o.mandates.substitute, name: 'Frieda Muster', rule: 'next_on_list' }, passedOver: [{ mandateId: o.mandates.standIn, name: 'Emil Muster', why: 'stands_in_already' }] });
    expect((await chair().post(`/participants/${seat(before, 'Paul').id}/stand-in`, { mandateId: o.mandates.substitute, itemId })).body).toMatchObject({ onlyItemId: itemId });
    expect(await gaps(m.id)).not.toEqual(expect.arrayContaining(['stand_in_missing']));
    expect(await gaps(m.id)).not.toContain('affected_member');

    await db.updateTable('council_settings').set({ factor_for_cases: true }).execute();
    await invite(m.id);
    await db.updateTable('council_settings').set({ factor_for_cases: false }).execute();
    // Frieda's mail names her item only, and that is all she sees.
    expect(sent.find((x) => x.to === 'substitute@example.org')!.text).toMatch(/Tagesordnung:\n3\. Personelle Maßnahme/);
    // The chair asks for a second factor: she hears of it before the meeting, the members do not (they know).
    expect(sent.filter((x) => x.text.includes('zweitem Faktor')).map((x) => x.to).sort()).toEqual(['standin@example.org', 'substitute@example.org']);
    expect((await load(m.id, 'substitute')).items.map((i) => i.position)).toEqual([3]);
    expect((await load(m.id, 'standIn')).items).toHaveLength(3);
    expect(type(await chair().patch(`/meetings/${m.id}`, { heldOn: addDays(day, 1) }))).toBe('meeting-invited');
  });

  it('asks for a reason when the person is not the proposal, and refuses a second stand-in and one for nobody', async () => {
    const m = await newMeeting();
    await item(m.id);
    await invite(m.id);
    const lena = seat(await load(m.id), 'Lena');
    const url = `/participants/${lena.id}/stand-in`;
    expect(type(await chair().post(url, { mandateId: o.mandates.substitute, note: 'Einzige Frau auf der Liste' }))).toBe('not-prevented');
    // "Could come but does not": nobody to invite, and nothing is missing.
    await chair().put(`/participants/${lena.id}/reply`, { reply: 'no', reason: 'not_prevented' });
    expect(type(await chair().post(url, { mandateId: o.mandates.substitute, note: 'Einzige Frau auf der Liste' }))).toBe('not-prevented');
    expect((await chair().get(url)).body).toEqual({ candidate: null, byHand: null, passedOver: [] });
    expect(await gaps(m.id)).not.toContain('stand_in_missing');

    await chair().put(`/participants/${lena.id}/reply`, { reply: 'no', reason: 'other' });
    expect(await gaps(m.id)).toContain('stand_in_missing');
    propose({ byHand: 'minority_minimum' });
    expect(type(await chair().post(url, { mandateId: o.mandates.substitute }))).toBe('stand-in-reason');
    expect((await o.as('member').post(url, { mandateId: o.mandates.substitute, note: 'Einzige Frau auf der Liste' })).status).toBe(403);
    sent = [];
    expect((await chair().post(url, { mandateId: o.mandates.substitute, note: 'Einzige Frau auf der Liste' })).body).toMatchObject({ rule: 'by_hand', ruleNote: 'Einzige Frau auf der Liste', invitation: 'sent' });
    expect(sent.map((x) => x.to)).toEqual(['substitute@example.org']);
    expect(type(await chair().post(url, { mandateId: o.mandates.standIn, note: 'Doppelt' }))).toBe('participant-one-stand-in');
    // Nobody votes for two members, and only a substitute stands in.
    await chair().put(`/participants/${seat(await load(m.id), 'Hanno').id}/reply`, { reply: 'no', reason: 'other' });
    expect(type(await chair().post(`/participants/${seat(await load(m.id), 'Hanno').id}/stand-in`, { mandateId: o.mandates.substitute, note: 'Doppelt' }))).toBe('participant-once');
    expect(type(await chair().post(`/participants/${seat(await load(m.id), 'Hanno').id}/stand-in`, { mandateId: o.mandates.deputy, note: 'Kein Ersatzmitglied' }))).toBe('participant-mandate');
  });

  it('a decline reaches chair and deputy once, ends the access of a stand-in and asks for the next one', async () => {
    const reply = (who: 'standIn' | 'member', body: object) => o.as(who).put(`/meetings/${o.meetingId}/reply`, body);
    expect((await reply('member', { reply: 'no' })).status).toBe(400);
    expect((await reply('member', { reply: 'no', reason: 'leave' })).body).toMatchObject({ own: true, reply: 'no', replyReason: 'leave' });
    await reply('member', { reply: 'no', reason: 'leave' });
    expect(sent.map((x) => x.to).sort()).toEqual(['deputy@example.org', 'otto@example.org']);
    for (const mail of sent) { checkMail(mail, 'de', `${config.publicUrl}/app`); expect(mail.text).not.toContain('Lena'); }

    sent = [];
    await db.updateTable('participant').set({ only_item_id: null }).where('id', '=', o.participants.standIn).execute();
    expect(await gaps(o.meetingId)).toContain('stand_in_missing');
    expect((await reply('standIn', { reply: 'no', reason: 'other' })).body).toMatchObject({ reply: 'no' });
    expect(sent).toHaveLength(2);
    expect((await o.as('standIn').get(`/meetings/${o.meetingId}`)).status).toBe(403);
    expect((await chair().get(`/meetings/${o.meetingId}/checks`)).body.gaps.filter((g: { key: string }) => g.key === 'stand_in_missing').map((g: { participantId: string }) => g.participantId)).toContain(o.participants.absent);
    expect((await chair().post(`/participants/${o.participants.absent}/stand-in`, { mandateId: o.mandates.substitute, note: 'Emil hat abgesagt' })).status).toBe(201);
    expect((await o.as('substitute').get(`/meetings/${o.meetingId}`)).status).toBe(200);
  });
});

describe('the check list', () => {
  it('says "complete" only when nothing is missing', async () => {
    await db.updateTable('council_settings').set({ invite_days: 7 }).execute();
    const m = await newMeeting({ heldOn: addDays(o.today, 3) });
    const i = await item(m.id, { goal: 'resolution' });
    expect((await gaps(m.id)).sort()).toEqual(['employer_not_told', 'notice_too_short', 'proposal_missing']);
    await chair().patch(`/meetings/${m.id}`, { heldOn: addDays(o.today, 7), employerToldOn: o.today });
    await chair().patch(`/agenda-items/${i.id}`, { proposal: 'Der Betriebsrat beschließt neue Stühle.' });
    expect((await chair().get(`/meetings/${m.id}/checks`)).body).toEqual({ complete: true, gaps: [] });
    await chair().del(`/participants/${seat(m, 'Sina').id}`);
    await person('Jana', 'jav');
    expect((await gaps(m.id)).sort()).toEqual(['jav_not_invited', 'sbv_not_invited']);
    await db.updateTable('council_term').set({ regular_end_on: addDays(o.today, 6) }).execute();
    expect(await gaps(m.id)).toContain('term_over');
    for (const lang of ['de', 'en']) {
      await db.updateTable('app_user').set({ ui_language: lang as 'de' }).execute();
      for (const g of (await chair().get(`/meetings/${m.id}/checks`)).body.gaps) expect(g.text).not.toMatch(/\{|wirksam|ordnungsgemäß|br\./);
    }
  });

  it('asks whether an invitation on the day before was in good time when the council has no rule', async () => {
    const short = await newMeeting({ heldOn: addDays(o.today, 1) }), early = await newMeeting();
    for (const x of [short, early]) await item(x.id);
    expect([(await gaps(short.id)).includes('notice_unclear'), (await gaps(early.id)).includes('notice_unclear')]).toEqual([true, false]);
  });

  it('warns about a meeting after the target day of a case, and when that day is unknown', async () => {
    const actor = { kind: 'user', id: o.users.chair, userId: o.users.chair, name: 'Otto', organizationId: o.organizationId, grants: [] } as Actor;
    const add = (caseId: string, ref: Parameters<typeof addCaseToMeeting>[3]) => db.transaction().execute((tx) => addCaseToMeeting(tx, actor, caseId, ref));
    const late = await add(o.caseId, { meeting: { heldOn: day, startsAt: '09:00', place: 'BR-Büro' } });
    expect(late.afterTarget).toBe(true);
    expect(await load(late.meetingId)).toMatchObject({ kind: 'extra', items: [{ title: `Personelle Maßnahme ${o.year}/001, § 99`, goal: 'resolution', hasCase: true }] });
    expect((await chair().get(`/meetings/${late.meetingId}/checks`)).body.gaps.find((g: { key: string }) => g.key === 'after_target').text).toContain('Sitzung liegt nach dem letzten sinnvollen Tag');
    await expect(add(o.caseId, { meetingId: late.meetingId })).rejects.toMatchObject({ type: 'case-on-agenda' });
    // Without the receipt there is no last day: not late, but never silently fine either.
    const unknown = await o.addCase(3, o.today, { received_on: null, received_by: null, documents: 'unknown', kind: 'dismissal_unknown' });
    expect((await add(unknown, { meetingId: late.meetingId })).afterTarget).toBe(false);
    expect((await chair().get(`/meetings/${late.meetingId}/checks`)).body.gaps.filter((g: { key: string }) => g.key === 'after_target')).toHaveLength(2);
    // An answered request waits for no meeting.
    await db.insertInto('case_reply').values({ organization_id: o.organizationId, case_id: o.caseId, kind: 'consent', written_on: o.today, delivered_on: o.today, delivered_to: 'Personalabteilung', proof: 'witness' }).execute().catch(() => null);
    const other = await add(await o.addCase(4, o.today), { meeting: { heldOn: addDays(o.today, 1), startsAt: '09:00', place: 'BR-Büro' } });
    expect(other.afterTarget).toBe(false);
    await expect(add('00000000-0000-4000-8000-000000000001', { meetingId: late.meetingId })).rejects.toMatchObject({ status: 404 });
  });
});

describe('cancelling', () => {
  it('tells everybody invited and takes the open items with wording and papers to the new day', async () => {
    const up = await app.inject({ method: 'POST', url: `/api/v1/agenda-items/${o.items.plain}/files?forGuests=true`, headers: { cookie: o.cookies.chair, 'content-type': 'application/octet-stream', 'x-file-name': 'plan.pdf', 'x-file-type': 'application/pdf' }, payload: Buffer.from('%PDF-1') });
    expect(up.statusCode).toBe(201);
    expect((await o.as('member').post(`/meetings/${o.meetingId}/cancel`, { reason: 'Hallenbrand' })).status).toBe(403);
    const r = (await chair().post(`/meetings/${o.meetingId}/cancel`, { reason: 'Der Raum ist gesperrt', copyTo: { heldOn: day, startsAt: '10:00', place: 'Kantine' } })).body;
    expect(r).toMatchObject({ told: 6, failed: 0, copyId: expect.any(String) });
    for (const mail of sent) { checkMail(mail, 'de', `${config.publicUrl}/app`); expect(mail.text).not.toContain('gesperrt'); }
    expect(await load(o.meetingId)).toMatchObject({ state: 'cancelled', cancelReason: 'Der Raum ist gesperrt' });
    const copy = await load(r.copyId);
    expect(copy).toMatchObject({ state: 'planned', startsAt: '10:00', place: 'Kantine', invitedAt: null });
    expect(copy.items.map((i) => [i.title, i.hasCase, i.announced])).toEqual([[`Personelle Maßnahme ${o.year}/001`, true, false], [`Personelle Maßnahme ${o.year}/002`, true, false], ['Pausenraum', false, false]]);
    const plain = (await chair().get(`/agenda-items/${copy.items[2]!.id}`)).body;
    expect(plain).toMatchObject({ proposal: `Entwurf zu ${EMPLOYEE.last}`, papers: [{ fileName: 'plan.pdf', forGuests: true }] });
    expect(type(await chair().post(`/meetings/${o.meetingId}/cancel`, { reason: 'Noch einmal' }))).toBe('meeting-over');
    expect(type(await o.as('member').put(`/meetings/${o.meetingId}/reply`, { reply: 'yes' }))).toBe('meeting-over');
  });

  it('is refused once the session is open, as is a supplement', async () => {
    await db.insertInto('minutes').values({ organization_id: o.organizationId, meeting_id: o.meetingId, begun_at: '13:00', general_encrypted: encrypt('x') }).execute();
    expect(type(await chair().post(`/meetings/${o.meetingId}/cancel`, { reason: 'Zu spät' }))).toBe('meeting-over');
    await item(o.meetingId, { title: 'Sommerfest' });
    expect(type(await invite(o.meetingId))).toBe('meeting-over');
  });
});

describe('who sees what', () => {
  const upload = (query: string, as: string) => app.inject({ method: 'POST', url: `/api/v1/agenda-items/${o.items.hiring}/files${query}`, headers: { cookie: as, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent('Anhörung.pdf'), 'x-file-type': 'application/pdf' }, payload: Buffer.from(`%PDF ${query}`) });

  it('proposal and papers of a case only with the right to it, guests only what is meant for them', async () => {
    const open = (await upload('?forGuests=true', o.cookies.chair)).json().id as string, closed = (await upload('?employerSecret=true', o.cookies.chair)).json().id as string;
    expect(type({ body: (await upload('?forGuests=true&employerSecret=true', o.cookies.chair)).json() })).toBe('attachment-guests');
    expect(type({ body: (await upload('', o.cookies.office)).json() })).toBe('cases-only');
    const view = async (who: 'member' | 'standIn' | 'office' | 'guest') => { const b = (await o.as(who).get(`/agenda-items/${o.items.hiring}`)).body; return [!!b.proposal, !!b.caseId, b.papers.length]; };
    expect(await view('member')).toEqual([true, true, 2]);
    expect(await view('standIn')).toEqual([true, true, 2]);
    expect(await view('office')).toEqual([false, false, 1]);
    expect(await view('guest')).toEqual([false, false, 1]);
    const file = async (who: 'member' | 'standIn' | 'office' | 'guest', id: string) => (await app.inject({ url: `/api/v1/agenda-items/${o.items.hiring}/files/${id}`, headers: { cookie: o.cookies[who] } })).statusCode;
    expect([await file('member', closed), await file('standIn', closed), await file('office', closed), await file('guest', closed), await file('guest', open)]).toEqual([200, 200, 404, 404, 200]);
    // Each look into the case is written down.
    expect((await db.selectFrom('audit_event').select('actor_user_id').where('action', '=', 'case.viewed').execute()).map((r) => r.actor_user_id)).toEqual(expect.arrayContaining([o.users.member, o.users.standIn]));
    // Emil is there for one item only.
    expect((await o.as('standIn').get(`/agenda-items/${o.items.plain}`)).status).toBe(404);
  });

  it('a guest who stands in for one item gets the proposal and the papers of that item only', async () => {
    const org = { organization_id: o.organizationId };
    const secret = (await db.insertInto('agenda_item').values({ ...org, meeting_id: o.meetingId, position: 4, title: 'Kantine', goal: 'resolution', proposal_encrypted: encrypt('Entwurf Kantine'), announced_at: new Date() }).returning('id').executeTakeFirstOrThrow()).id;
    const paper = (await app.inject({ method: 'POST', url: `/api/v1/agenda-items/${secret}/files?employerSecret=true`, headers: { cookie: o.cookies.chair, 'content-type': 'application/octet-stream', 'x-file-name': 'kosten.pdf', 'x-file-type': 'application/pdf' }, payload: Buffer.from('%PDF') })).json().id as string;
    // Sina, the SBV, is also a substitute member and stands in for Lena on the item without a case.
    const mandate = await db.insertInto('mandate').values({ ...org, term_id: o.termId, person_id: o.people.guest, kind: 'substitute', list_label: 'A', list_place: 8, gender: 'f', starts_on: '2026-05-01' }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('participant').values({ ...org, meeting_id: o.meetingId, mandate_id: mandate.id, role: 'stand_in', stands_for: o.participants.member, only_item_id: o.items.plain, rule: 'next_on_list', rule_note: 'Liste A, Platz 8', invited_at: new Date(), channel: 'email' }).execute();
    const sina = o.as('guest');
    expect((await sina.get(`/agenda-items/${o.items.plain}`)).body).toMatchObject({ proposal: `Entwurf zu ${EMPLOYEE.last}` });
    expect((await sina.get(`/agenda-items/${secret}`)).body).toMatchObject({ title: 'Kantine', proposal: null, papers: [] });
    expect((await app.inject({ url: `/api/v1/agenda-items/${secret}/files/${paper}`, headers: { cookie: o.cookies.guest } })).statusCode).toBe(404);
    // The case is one more item of the meeting for her, without what belongs to it.
    expect((await sina.get(`/agenda-items/${o.items.hiring}`)).body).toMatchObject({ proposal: null, caseId: null, papers: [] });
  });

  it('a stand-in and the SBV see their meeting without the reasons of others, until the end of the day', async () => {
    await newMeeting();
    for (const who of ['standIn', 'guest'] as const) {
      expect((await o.as(who).get('/meetings')).body.items.map((m: { id: string }) => m.id)).toEqual([o.meetingId]);
      const m = await load(o.meetingId, who);
      expect(m.items.length).toBe(who === 'guest' ? 3 : 1);
      expect(seat(m, 'Hanno')).toMatchObject({ reply: 'no', replyReason: null });
      expect(m.participants!.filter((p) => p.own)).toHaveLength(1);
      expect(m.participants!.find((p) => p.own)!.invitation).toBe('opened');
    }
    await moveMeeting(ctx, o, -1);
    expect((await o.as('guest').get(`/meetings/${o.meetingId}`)).status).toBe(404);
    expect((await o.as('guest').get(`/agenda-items/${o.items.plain}`)).status).toBe(404);
    expect((await o.as('guest').get('/meetings')).body.items).toEqual([]);
    expect((await load(o.meetingId, 'member')).id).toBe(o.meetingId);
  });

  it('an agent writes drafts with title and goal, sees no person, and a person adopts or deletes them', async () => {
    const { agent } = await agentTokens(ctx, o);
    const bot = client(app, { token: agent });
    const m = (await bot.post('/meetings', { heldOn: day, startsAt: '13:00', place: 'BR-Büro' })).body as MeetingDetail;
    expect(m).toMatchObject({ state: 'draft', viaAgent: true });
    expect(m.participants).toBeUndefined();
    expect(type(await bot.post(`/meetings/${m.id}/items`, { title: 'Dienstplan', goal: 'resolution', proposal: 'x' }))).toBe('agent-fields');
    const [a, b] = [(await bot.post(`/meetings/${m.id}/items`, { title: 'Dienstplan', goal: 'resolution' })).body, (await bot.post(`/meetings/${m.id}/items`, { title: 'Kantine', goal: 'information' })).body];
    expect(a).toMatchObject({ draft: true });
    expect(type(await invite(m.id))).toBe('meeting-draft');
    expect((await chair().post(`/meetings/${m.id}/adopt`)).body.state).toBe('planned');
    expect(type(await invite(m.id))).toBe('agenda-draft');
    expect((await chair().post(`/agenda-items/${a.id}/adopt`)).body.draft).toBe(false);
    expect((await chair().del(`/agenda-items/${b.id}`)).status).toBe(204);
    expect((await invite(m.id)).status).toBe(200);
    const seen = JSON.stringify((await bot.get(`/meetings/${o.meetingId}`)).body);
    expect(seen).not.toMatch(/Muster|Beispielfrau|"participants"/);
  });

  it('counts a guest from outside: by name, on paper, taken off again before the invitation', async () => {
    const m = await newMeeting();
    const g = (await chair().post(`/meetings/${m.id}/guests`, { name: 'Gisela Gewerkschaft', kind: 'union' })).body;
    expect(g).toMatchObject({ role: 'guest', guestKind: 'union', name: 'Gisela Gewerkschaft' });
    expect(type(await chair().post(`/meetings/${m.id}/guests`, { mandateId: o.mandates.guest }))).toBe('participant-once');
    expect(type(await chair().post(`/meetings/${m.id}/guests`, { mandateId: o.mandates.member }))).toBe('participant-mandate');
    expect(type(await chair().del(`/participants/${seat(m, 'Lena').id}`))).toBe('member-stays');
    await item(m.id);
    expect((await invite(m.id)).body).toMatchObject({ byHand: 1 });
    const { rows } = await sql<{ n: number }>`select count(*)::int as n from participant where meeting_id = ${m.id} and invited_at is null`.execute(db);
    expect(rows[0]!.n).toBe(0);
  });
});
