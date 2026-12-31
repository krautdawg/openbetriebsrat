import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/server/auth/password.ts';
import { config } from '../../src/server/config.ts';
import type { CaseDetail, CaseRow } from '../../src/shared/br/cases.ts';
import type { CouncilPage } from '../../src/shared/br/council.ts';
import type { MeetingDetail } from '../../src/shared/br/meetings.ts';
import type { Resolution, Session } from '../../src/shared/br/session.ts';
import { client, reset, setupOrganization, testApp } from '../helpers.ts';
import { clock, sample, upload } from './import/helpers.ts';

/**
 * The worked example of design section 8 as one story through the API: a council that comes with three lists, one meeting on
 * Monday 22 March 2027, and what follows. Its eleven lines are the eleven tests below; each builds on the one before.
 * The rules behind each line, one by one and with their refusals, are in the tests beside this file.
 */
config.filesDir = await mkdtemp(join(tmpdir(), 'obr-acceptance-'));
const ctx = await testApp();
const today = await clock(ctx);
afterAll(async () => { await today.reset(); await ctx.close(); });

const PASSWORD = 'ein-sehr-langes-passwort';
type Name = 'Otto' | 'Lena' | 'Hanno' | 'Paul' | 'Emil' | 'Frieda' | 'Käthe' | 'Axel' | 'Bodo' | 'Gerd';
let otto: ReturnType<typeof client>, cookie: string, meetingId: string, f1Refusal: Resolution, gerdsSession: typeof otto;
const mandate = {} as Record<Name, string>;
/** Case ids by the number of the example: F1 to F10. */
const f: string[] = [];
const items: Record<'f1' | 'f4' | 'f2' | 'rota' | 'party', string> = { f1: '', f4: '', f2: '', rota: '', party: '' };

/** The answer of a call that must work. */
const ok = async <T>(r: Promise<{ status: number; body: unknown }>): Promise<T> => { const { status, body } = await r; expect(status, JSON.stringify(body)).toBeLessThan(300); return body as T; };
const refused = async (r: Promise<{ status: number; body: unknown }>) => { const { status, body } = await r; expect(status, JSON.stringify(body)).toBeGreaterThanOrEqual(400); return String((body as { type: string }).type).split('/').at(-1); };
const load = (id = meetingId) => ok<MeetingDetail>(otto.get(`/meetings/${id}`));
const minutes = (id = meetingId) => ok<Session>(otto.get(`/meetings/${id}/minutes`));
const oneCase = (id: string) => ok<CaseDetail>(otto.get(`/cases/${id}`));
const vote = (itemId: string, yes: number, no: number, abstained: number, more: object = {}) => otto.post(`/agenda-items/${itemId}/resolutions`, { wording: 'Der Betriebsrat stimmt dem Antrag zu.', yes, no, abstained, ...more });
const refusal = (resolutionId?: string, more: object = {}) => ({ kind: 'refuse', resolutionId, grounds: [5], reasons: 'Die Stelle wurde im Betrieb nicht ausgeschrieben.', ...more });
const deliver = (replyId: string) => otto.put(`/replies/${replyId}/delivery`, { deliveredOn: '2027-03-22', deliveredAt: '15:40', deliveredTo: 'Frau Personal', proof: 'receipt_signed', proofNote: 'Kopie mit Kürzel' });
const seatOf = (m: MeetingDetail, name: Name) => m.participants!.find((p) => p.mandateId === mandate[name] && p.role === 'member')!;

async function signedIn(name: Name) {
  const { person_id, organization_id } = await ctx.db.selectFrom('mandate').select(['person_id', 'organization_id']).where('id', '=', mandate[name]).executeTakeFirstOrThrow();
  const email = `${name.toLowerCase()}.konto@example.org`;
  const user = await ctx.db.insertInto('app_user').values({ organization_id, email, name, password_hash: await hashPassword(PASSWORD) }).returning('id').executeTakeFirstOrThrow();
  await ctx.db.insertInto('person_account').values({ organization_id, person_id, user_id: user.id }).execute();
  const login = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: PASSWORD } });
  return client(ctx.app, { cookie: `ov_session=${login.cookies.find((c) => c.name === 'ov_session')!.value}` });
}

async function readIn(layout: 'council' | 'resolutions' | 'cases', file: string, decisions?: Record<string, string>) {
  const { body } = await upload(ctx, cookie, layout, sample(file), file);
  if (decisions) await ok(otto.patch(`/imports/${body.id}`, { decisions }));
  await ok(otto.post(`/imports/${body.id}/commit`));
}

beforeAll(async () => {
  await reset(ctx.db);
  ({ cookie } = await setupOrganization(ctx.app, { organizationName: 'Betriebsrat Beispielwerk', email: 'otto@example.org' }));
  // Attendance, minutes and delivery are saved over a version (If-Match); this story is not about two people at once.
  otto = { ...client(ctx.app, { cookie }), put: async (url, payload) => {
    const r = await ctx.app.inject({ method: 'PUT', url: `/api/v1${url}`, headers: { cookie, 'if-match': '*' }, payload: payload as object });
    return { status: r.statusCode, body: r.json(), headers: r.headers };
  } };
  await ctx.db.updateTable('person').set({ first_name: 'Otto', last_name: 'Beispiel' }).execute();
  await ctx.db.updateTable('council_term').set({ seats: 7 }).execute();
  await today.set('2027-03-22');
}, 60_000);

describe('the worked example, line by line', () => {
  it('1: ten requests from the list, each with its day and its group', async () => {
    await readIn('council', 'excel-gremium.csv', { election: 'lists', minority: 'f', minority_min: '2', deputy: '8' });
    await readIn('resolutions', 'excel-beschlussliste.csv');
    await readIn('cases', 'excel-fristenliste.csv', { receiver: 'chair', 'reply:8': 'refuse', 'reply:11': 'refuse' });
    const { items: rows } = await ok<{ items: CaseRow[] }>(otto.get('/cases'));
    const f0 = (r: CaseRow) => `F${Number(r.number.split('/')[1])}`;
    for (const r of rows) f[Number(f0(r).slice(1))] = r.id;
    expect(rows.map((r) => [f0(r), r.group, r.periods[0]!.endsOn, r.periods[0]!.actBy, r.periods[0]!.targetOn])).toEqual([
      ['F6', 'clear_up', null, null, null], ['F8', 'clear_up', '2027-03-16', '2027-03-16', '2027-03-16'], ['F10', 'clear_up', '2027-03-17', '2027-03-17', '2027-03-17'],
      ['F4', 'today', '2027-03-22', '2027-03-22', '2027-03-19'], ['F9', 'today', null, '2027-03-22', '2027-03-19'], ['F1', 'today', '2027-03-22', '2027-03-22', '2027-03-22'],
      ['F5', 'coming', null, '2027-03-23', '2027-03-23'], ['F3', 'coming', '2027-03-25', '2027-03-25', '2027-03-25'], ['F2', 'coming', '2027-03-30', '2027-03-30', '2027-03-25'],
      ['F7', 'done', '2027-03-17', '2027-03-17', '2027-03-17'],
    ]);
    expect((await oneCase(f[3]!)).periods[0]!.lateReceipt).toBe(true);
    expect((await oneCase(f[10]!)).nextStep).toBe('enter_delivery');
    for (const [land, last] of [['NW', '2027-05-28'], ['BE', '2027-05-27'], ['SN', '2027-05-27']]) {
      expect((await ok<{ periods: { endsOn: string }[] }>(otto.get(`/deadline-calculation?kind=hiring&receivedOn=2027-05-20&receivedBy=chair&documents=complete&land=${land}`))).periods[0]!.endsOn, land).toBe(last);
    }
  });

  it('3: the council takes no eighth member, no second chair and no place twice', async () => {
    const { term, mandates, offices } = await ok<CouncilPage>(otto.get('/council'));
    for (const m of mandates) mandate[(m.person.name.includes(',') ? m.person.name.split(', ')[1] : m.person.name.split(' ')[0]) as Name] = m.id;
    expect(Object.keys(mandate)).toHaveLength(10);
    expect(offices.map((o) => [o.office, o.mandateId]).sort()).toEqual([['chair', mandate.Otto], ['deputy', mandate.Käthe]]);
    const add = (kind: string, listPlace: number) => refused(otto.post('/mandates', { termId: term!.id, person: { lastName: 'Achte' }, kind, startsOn: '2027-03-22', listLabel: 'A', listPlace }));
    expect([await add('member', 9), await add('substitute', 5)]).toEqual(['mandate-seats', 'mandate-place']);
    // Substitutes have no rights of their own.
    gerdsSession = await signedIn('Gerd');
    expect(await refused(gerdsSession.get('/cases'))).toBe('no-mandate');
  });

  it('4: Emil for Hanno, Frieda for Paul and his item only, the rest by hand', async () => {
    await ok(otto.post('/absences', { mandateId: mandate.Hanno, startsOn: '2027-03-22', endsOn: '2027-03-22', reason: 'leave' }));
    await ok(otto.patch(`/cases/${f[2]}`, { affectedMandateId: mandate.Paul }));
    const onAgenda = async (id: string) => (await ok<{ itemId: string }>(otto.post(`/cases/${id}/agenda`, { meetingId }))).itemId;
    ({ meetingId, itemId: items.f1 } = await ok<{ meetingId: string; itemId: string }>(otto.post(`/cases/${f[1]}/agenda`, { meeting: { heldOn: '2027-03-22', startsAt: '13:00', place: 'BR-Büro' } })));
    items.f4 = await onAgenda(f[4]!);
    items.f2 = await onAgenda(f[2]!);
    items.rota = (await ok<{ id: string }>(otto.post(`/meetings/${meetingId}/items`, { title: 'Dienstplan April', goal: 'resolution' }))).id;

    const m = await load();
    const ask = async (name: Name, itemId?: string) => (await ok<{ candidate: { mandateId: string } | null; byHand: string | null }>(otto.get(`/participants/${seatOf(m, name).id}/stand-in${itemId ? `?itemId=${itemId}` : ''}`)));
    expect((await ask('Hanno')).candidate?.mandateId).toBe(mandate.Emil);
    expect([(await ask('Lena')).byHand, (await ask('Axel')).byHand]).toEqual(['minority_minimum', 'list_used_up']);
    await ok(otto.post(`/participants/${seatOf(m, 'Hanno').id}/stand-in`, { mandateId: mandate.Emil }));
    expect((await ask('Paul', items.f2)).candidate?.mandateId).toBe(mandate.Frieda);
    await ok(otto.post(`/participants/${seatOf(m, 'Paul').id}/stand-in`, { mandateId: mandate.Frieda, itemId: items.f2 }));

    // On paper to everybody, so the example sends no mail.
    await ok(otto.post(`/meetings/${meetingId}/invitation`, { byHand: (await load()).participants!.map((p) => p.id) }));
    expect(await refused(otto.patch(`/meetings/${meetingId}`, { heldOn: '2027-03-23' }))).toBe('meeting-invited');
    expect((await load()).items.map((i) => i.title).join(' ')).not.toMatch(/Beispiel|Fiktiv|Müster/);
  });

  it('2 and 5: majorities of seven, then of six, with numbers that go on after 2027/015', async () => {
    await ok(otto.post(`/meetings/${meetingId}/session`, { begunAt: '13:00' }));
    const seats = (await load()).participants!;
    await ok(otto.put(`/meetings/${meetingId}/attendance`, seats.map((p) => (p.mandateId === mandate.Hanno ? { participantId: p.id, present: false } : { participantId: p.id, present: true, mode: 'room' }))));
    const s = await minutes();
    expect(s.items.map((i) => i.voters)).toEqual([7, 7, 7, 7]);

    f1Refusal = await ok<Resolution>(vote(items.f1, 5, 1, 1));
    const results = [f1Refusal, await ok<Resolution>(vote(items.f4, 3, 3, 1)), await ok<Resolution>(vote(items.f2, 4, 3, 0)), await ok<Resolution>(vote(items.rota, 4, 2, 1))];
    expect(results.map((r) => [r.number, r.adopted, r.present])).toEqual([['2027/016', true, 7], ['2027/017', false, 7], ['2027/018', true, 7], ['2027/019', true, 7]]);

    const axel = seats.find((p) => p.mandateId === mandate.Axel)!.id;
    items.party = (await ok<{ id: string }>(otto.post(`/meetings/${meetingId}/items`, { title: 'Sommerfest', goal: 'resolution' }))).id;
    await ok(otto.put(`/meetings/${meetingId}/attendance`, [{ participantId: axel, present: true, mode: 'room', untilItemId: items.rota }]));
    await ok(otto.put(`/agenda-items/${items.party}/admission`, { yes: 5, present: 6 }));
    expect(await refused(vote(items.party, 3, 2, 1))).toBe('item-not-announced');
    await ok(otto.put(`/agenda-items/${items.party}/admission`, { yes: 6, present: 6 }));
    expect(await ok<Resolution>(vote(items.party, 3, 2, 1))).toMatchObject({ number: '2027/020', adopted: false, present: 6 });
  });

  it('6: F1 is answered only when the letter has arrived', async () => {
    const answer = (body: object) => otto.post(`/cases/${f[1]}/replies`, body);
    const { resolutions: [rejected] } = await oneCase(f[4]!), { resolutions: [ofF2] } = await oneCase(f[2]!);
    expect([await refused(answer(refusal())), await refused(answer(refusal(rejected!.id))), await refused(answer(refusal(ofF2!.id))), await refused(answer(refusal(f1Refusal.id, { grounds: [] })))])
      .toEqual(['reply-resolution', 'reply-resolution-fits', 'reply-resolution-fits', 'reply-grounds']);
    const letter = await ok<{ id: string }>(answer(refusal(f1Refusal.id)));
    const pdf = await ctx.app.inject({ url: `/api/v1/replies/${letter.id}/letter.pdf`, headers: { cookie } });
    expect((await PDFDocument.load(pdf.rawPayload)).getPageCount()).toBe(1);
    expect(await oneCase(f[1]!)).toMatchObject({ group: 'today', nextStep: 'enter_delivery', periods: [{ state: 'last_day', answeredOn: null, word: { word: 'yes', voice: 'silent' } }] });
    await ok(deliver(letter.id));
    expect(await oneCase(f[1]!)).toMatchObject({ group: 'done', periods: [{ state: 'answered', answeredOn: '2027-03-22', endsOn: '2027-03-22', word: { word: 'no', voice: 'own' } }] });
  });

  it('7: minutes are closed by two signatures under a print; an objection is added', async () => {
    await ok(otto.patch(`/meetings/${meetingId}/minutes`, { endedAt: '14:20', leaderMandateId: mandate.Otto, writerMandateId: mandate.Lena }));
    const sign = (secondId: string) => otto.put(`/meetings/${meetingId}/minutes/signature`, { signedOn: '2027-03-22', chairId: mandate.Otto, secondId, originalPlace: 'Ordner Niederschriften' });
    expect([await refused(sign(mandate.Lena)), await refused(sign(mandate.Otto))]).toEqual(['not-printed', 'validation']);
    await ok(otto.post(`/meetings/${meetingId}/minutes/print`));
    await ok(sign(mandate.Lena));
    expect(await refused(otto.patch(`/meetings/${meetingId}/minutes`, { general: 'Nachtrag' }))).toBe('record-signed');
    expect(await refused(otto.patch(`/resolutions/${f1Refusal.id}`, { yes: 6, no: 0 }))).toBe('record-signed');
    await ok(otto.post(`/meetings/${meetingId}/minutes/notes`, { kind: 'objection', raisedBy: 'Bodo Still', raisedOn: '2027-03-22', text: 'Meine Frage zum Dienstplan fehlt.' }));
    expect((await minutes()).notes).toMatchObject([{ raisedBy: 'Bodo Still' }]);
  });

  it('9: Emil and Frieda have access until the end of the day; Gerd moves up without anybody at midnight', async () => {
    const emil = await signedIn('Emil'), frieda = await signedIn('Frieda'), gerd = gerdsSession;
    const sees = async (who: typeof emil) => ((await who.get(`/meetings/${meetingId}`)).body as MeetingDetail).items?.map((i) => i.position);
    expect([await sees(emil), await sees(frieda), await sees(gerd)]).toEqual([[1, 2, 3, 4, 5], [3], undefined]);
    await today.set('2027-03-23');
    expect([(await emil.get(`/meetings/${meetingId}`)).status, (await frieda.get(`/meetings/${meetingId}`)).status].every((s) => s >= 400)).toBe(true);

    await ok(otto.post(`/mandates/${mandate.Bodo}/end`, { lastDay: '2027-03-31', reason: 'Wechselt den Betrieb' }));
    await ok(otto.post(`/mandates/${mandate.Gerd}/move-up`, { from: '2027-04-01', reason: 'Nächster Platz auf Liste C' }));
    await today.set('2027-03-31');
    expect((await gerd.get('/cases')).status).toBe(403);
    await today.set('2027-04-01');
    expect((await gerd.get('/cases')).status).toBe(200);
  });

  it('10: closed cases come up for erasure to the day', async () => {
    await today.set('2027-03-22');
    await ok(otto.post(`/cases/${f[1]}/close`, { as: 'answered' }));
    // Nobody voted on F3: saying nothing closes it once its last day is over.
    await today.set('2027-03-26');
    await ok(otto.post(`/cases/${f[3]}/close`, { as: 'no_statement', reason: 'Keine Bedenken' }));
    await today.set('2027-04-02');
    await ok(otto.patch(`/cases/${f[3]}`, { dismissedOn: '2027-03-31' }));
    // The papers of a hiring are due at once; the case itself is meant here.
    const due = async (on: string) => { await today.set(on); return (await ok<{ proposals: { caseId: string; dueOn: string; reason: string }[] }>(otto.get('/retention'))).proposals.filter((p) => p.reason !== 'hiring_files').map((p) => [p.caseId, p.dueOn]); };
    expect(await due('2027-09-21')).toEqual([]);
    expect(await due('2027-09-22')).toEqual([[f[1], '2027-09-22']]);
    expect(await due('2027-10-30')).not.toContainEqual([f[3], '2027-10-31']);
    expect(await due('2027-10-31')).toContainEqual([f[3], '2027-10-31']);
    await today.set('2027-11-01');
    await ok(otto.post(`/cases/${f[3]}/keep`, { reason: 'Klage wird geprüft' }));
    expect(await due('2028-04-30')).not.toContainEqual([f[3], '2028-05-01']);
    expect(await due('2028-05-01')).toContainEqual([f[3], '2028-05-01']);
  });

  it('8 and the last part of 11: the SBV suspends the refusal of F1, and the second vote rejects it', async () => {
    await today.set('2027-03-23');
    await ok(otto.post(`/cases/${f[1]}/reopen`, { reason: 'Aussetzung durch die SBV' }));
    const suspend = () => otto.put(`/resolutions/${f1Refusal.id}/suspension`, { by: 'sbv', on: '2027-03-23' });
    // The letter has arrived: the week no longer changes that. Only without a valid letter does the resolution rest.
    expect(await refused(suspend())).toBe('answer-arrived');
    for (const r of (await oneCase(f[1]!)).replies.filter((x) => x.delivery && !x.voided && x.resolutionId === f1Refusal.id)) await ok(otto.post(`/replies/${r.id}/void`, { reason: 'An die falsche Stelle' }));
    expect(await ok<Resolution>(suspend())).toMatchObject({ suspension: { by: 'sbv', restsUntil: '2027-03-29', caseEndsOn: '2027-03-22' } });

    await today.set('2027-03-30');
    const last = f[2]!;
    expect((await oneCase(last)).periods[0]!.endsOn).toBe('2027-03-30');
    expect(await refused(otto.put(`/resolutions/${(await oneCase(last)).resolutions[0]!.id}/suspension`, { by: 'sbv', on: '2027-03-30' }))).toBe('suspension-day');

    const again = await ok<{ meetingId: string; itemId: string }>(otto.post(`/cases/${f[1]}/agenda`, { meeting: { heldOn: '2027-03-30', startsAt: '10:00', place: 'BR-Büro' } }));
    const all = (await load(again.meetingId)).participants!;
    await ok(otto.post(`/meetings/${again.meetingId}/invitation`, { byHand: all.map((p) => p.id) }));
    await ok(otto.post(`/meetings/${again.meetingId}/session`, { begunAt: '10:00' }));
    await ok(otto.put(`/meetings/${again.meetingId}/attendance`, all.map((p) => ({ participantId: p.id, present: true, mode: 'room' }))));
    expect(await ok<Resolution>(vote(again.itemId, 2, 5, 0, { confirmsId: f1Refusal.id }))).toMatchObject({ adopted: false, confirmsId: f1Refusal.id });
    expect(await refused(otto.post(`/cases/${f[1]}/replies`, refusal(f1Refusal.id)))).toBe('resolution-replaced');
  });

  it('11: § 103 without a ground, a statement to the authority, and two dismissals in one request', async () => {
    const heldOn = '2027-03-30';
    const create = async (body: object) => (await ok<{ id: string }>(otto.post('/cases', { receivedOn: '2027-03-29', receivedBy: 'chair', documents: 'complete', ...body }))).id;
    const mass = await create({ kind: 'other', dueOn: '2027-04-12', dueSetBy: 'Werkleitung' }), guarded = await create({ kind: 'protected_person' }), both = await create({ kind: 'dismissal_both' });
    const { meetingId: id, itemId } = await ok<{ meetingId: string; itemId: string }>(otto.post(`/cases/${mass}/agenda`, { meeting: { heldOn, startsAt: '15:00', place: 'BR-Büro' } }));
    const other = async (c: string) => (await ok<{ itemId: string }>(otto.post(`/cases/${c}/agenda`, { meetingId: id }))).itemId;
    const [two, three] = [await other(guarded), await other(both)];
    const all = (await load(id)).participants!;
    await ok(otto.post(`/meetings/${id}/invitation`, { byHand: all.map((p) => p.id) }));
    await ok(otto.post(`/meetings/${id}/session`, { begunAt: '15:00' }));
    await ok(otto.put(`/meetings/${id}/attendance`, all.map((p) => ({ participantId: p.id, present: true, mode: 'room' }))));
    const [r1, r2, r3] = [await ok<Resolution>(vote(itemId, 7, 0, 0)), await ok<Resolution>(vote(two, 6, 1, 0)), await ok<Resolution>(vote(three, 7, 0, 0))];
    const answered = async (c: string, body: object) => {
      const { id: reply } = await ok<{ id: string }>(otto.post(`/cases/${c}/replies`, body));
      await ok(otto.put(`/replies/${reply}/delivery`, { deliveredOn: heldOn, deliveredTo: 'Empfang', proof: 'witness' }));
    };
    const close = (c: string) => otto.post(`/cases/${c}/close`, { as: 'answered' });

    await answered(guarded, { kind: 'refuse', resolutionId: r2.id, reasons: 'Der Vorwurf ist nicht belegt.' });
    expect((await oneCase(guarded)).group).toBe('done');

    await answered(mass, { kind: 'statement', resolutionId: r1.id, reasons: 'Wir haben beraten.', addressedTo: 'Agentur für Arbeit Beispielstadt' });
    expect(await oneCase(mass)).toMatchObject({ nextStep: 'write_reply', periods: [{ endsOn: '2027-04-12', answeredOn: null }] });
    expect(await refused(close(mass))).toBe('delivery-missing');
    await answered(mass, { kind: 'statement', resolutionId: r1.id, reasons: 'Wir haben beraten.' });
    await ok(close(mass));

    await answered(both, { kind: 'objection', covers: 'week', resolutionId: r3.id, grounds: [3], reasons: 'Im Versand ist eine Stelle frei.' });
    expect(await refused(close(both))).toBe('delivery-missing');
    await answered(both, { kind: 'concerns', covers: 'three_days', resolutionId: r3.id, reasons: 'Ein wichtiger Grund ist nicht genannt.' });
    await ok(close(both));
  });
});
