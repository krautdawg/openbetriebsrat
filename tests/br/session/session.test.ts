import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { paperFor } from '../../../src/server/br/minutes.ts';
import type { Resolution, Session } from '../../../src/shared/br/session.ts';
import { addDays } from '../../../src/shared/dates.ts';
import { reset, testApp } from '../../helpers.ts';
import { EMPLOYEE, exampleCouncil, moveMeeting, type ExampleCouncil, type Who } from '../fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-session-'));
const ctx = await testApp();
const { db, app } = ctx;
afterAll(() => ctx.close());

let o: ExampleCouncil, seats: string[];
/** A request with If-Match, `*` unless the test is about versions. */
async function call<T = Session>(who: Who, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown, ifMatch = '*') {
  const res = await app.inject({ method, url: `/api/v1${url}`, headers: { cookie: o.cookies[who], 'if-match': ifMatch, ...(method === 'POST' && { 'idempotency-key': crypto.randomUUID() }) }, ...(method !== 'GET' && { payload: (payload ?? {}) as object }) });
  const json = String(res.headers['content-type']).includes('json');
  return { status: res.statusCode, body: (json ? res.json() : null) as T, type: res.statusCode >= 400 ? String(res.json().type).split('/').at(-1) : '', raw: res.rawPayload, headers: res.headers };
}
const m = (path = '') => `/meetings/${o.meetingId}${path}`;
const load = async (who: Who = 'chair') => (await call(who, 'GET', m('/minutes'))).body;
const there = (ids: string[], present = true) => ids.map((participantId) => ({ participantId, present, ...(present && { mode: 'room' }) }));
const vote = (item: string, yes: number, no: number, abstained = 0, more: object = {}) => call<Resolution>('chair', 'POST', `/agenda-items/${item}/resolutions`, { wording: 'Der Betriebsrat stimmt zu.', yes, no, abstained, ...more });
const item = (s: Session, id: string) => s.items.find((i) => i.id === id)!;

/** Three more members, so that seven people vote as in line 5 of the worked example: 7 sit, Hanno came after all. */
beforeEach(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
  const org = { organization_id: o.organizationId };
  // Fred's seat is needed; he left long ago here.
  await db.updateTable('mandate').set({ ends_on: '2026-05-02' }).where('id', '=', o.mandates.former).execute();
  seats = [o.participants.chair, o.participants.deputy, o.participants.member, o.participants.absent];
  for (const [n, name] of ['Axel', 'Bodo', 'Paul'].entries()) {
    const person = await db.insertInto('person').values({ ...org, first_name: name, last_name: 'Muster' }).returning('id').executeTakeFirstOrThrow();
    const mandate = await db.insertInto('mandate').values({ ...org, term_id: o.termId, person_id: person.id, kind: 'member', list_label: 'B', list_place: n + 2, gender: 'm', starts_on: '2026-05-03' }).returning('id').executeTakeFirstOrThrow();
    seats.push((await db.insertInto('participant').values({ ...org, meeting_id: o.meetingId, mandate_id: mandate.id, role: 'member', invited_at: new Date(), channel: 'email' }).returning('id').executeTakeFirstOrThrow()).id);
  }
});
const open = async () => {
  expect((await call('chair', 'POST', m('/session'), { begunAt: '13:00' })).status).toBe(201);
  expect((await call('chair', 'PUT', m('/attendance'), [...there(seats), ...there([o.participants.standIn], false)])).status).toBe(200);
};
const lateItem = async () => (await db.insertInto('agenda_item').values({ organization_id: o.organizationId, meeting_id: o.meetingId, position: 4, title: 'Sommerfest', goal: 'resolution' }).returning('id').executeTakeFirstOrThrow()).id;

describe('session', () => {
  it('opens on its day only, once, and proposes the chair or the deputy as leader', async () => {
    await moveMeeting(ctx, o, 1);
    expect(await call('chair', 'POST', m('/session'))).toMatchObject({ status: 409, type: 'meeting-later' });
    expect((await vote(o.items.plain, 4, 0)).type).toBe('vote-not-open');
    await moveMeeting(ctx, o, 0);
    await db.updateTable('participant').set({ reply: 'no', reply_reason: 'other', replied_at: new Date() }).where('id', '=', o.participants.chair).execute();
    const opened = await call('chair', 'POST', m('/session'), { begunAt: '13:00' });
    expect(opened).toMatchObject({ status: 201, body: { opened: true, begunAt: '13:00', leaderMandateId: o.mandates.deputy } });
    expect(await call('chair', 'POST', m('/session'))).toMatchObject({ status: 409, type: 'meeting-over' });
  });

  it('counts line 5: seven voters, then six, and a late item only when all six agree', async () => {
    await open();
    expect(item(await load(), o.items.hiring)).toMatchObject({ voters: 7, quorum: true });
    expect(await vote(o.items.hiring, 5, 1, 1)).toMatchObject({ status: 201, body: { number: `${o.year}/001`, adopted: true, present: 7, base: 7 } });
    expect((await vote(o.items.other, 3, 3, 1)).body).toMatchObject({ number: `${o.year}/002`, adopted: false });
    expect((await vote(o.items.plain, 4, 3)).body.adopted).toBe(true);

    // Axel leaves after the last vote. Nothing that was counted changes.
    const axel = seats[4]!;
    const summer = await lateItem();
    expect(await call('chair', 'PUT', m('/attendance'), there([axel], false))).toMatchObject({ status: 409, type: 'since-when' });
    const left = await call('chair', 'PUT', m('/attendance'), [{ participantId: axel, present: true, mode: 'room', untilItemId: o.items.plain }]);
    expect(left.status).toBe(200);
    expect(item(left.body, summer)).toMatchObject({ voters: 6, announced: false, admitted: false, absences: [{ participantId: axel, reason: 'left' }] });
    expect(item(left.body, o.items.hiring).resolutions[0]).toMatchObject({ present: 7, adopted: true });
    expect(left.body.attendance.find((a) => a.participantId === axel)).toMatchObject({ present: true, fromItemId: null, untilItemId: o.items.plain });

    await call('chair', 'PUT', `/agenda-items/${summer}/admission`, { yes: 5, present: 6 });
    expect((await vote(summer, 3, 2, 1)).type).toBe('item-not-announced');
    expect(item((await call('chair', 'PUT', `/agenda-items/${summer}/admission`, { yes: 6, present: 6 })).body, summer).admitted).toBe(true);
    expect((await vote(summer, 3, 2, 1)).body).toMatchObject({ number: `${o.year}/004`, adopted: false, present: 6 });
    // A point added now finds Axel gone as well.
    const more = (await call('chair', 'POST', m('/items'), { title: 'Verschiedenes', goal: 'resolution' })).body as unknown as { id: string };
    expect(item((await call('chair', 'GET', m('/minutes'))).body, more.id)).toMatchObject({ voters: 6, absences: [{ participantId: axel, reason: 'left' }] });
  });

  it('keeps somebody who left after the last item away from one that is added later', async () => {
    await open();
    const [axel, bodo] = [seats[4]!, seats[5]!];
    await call('chair', 'PUT', m('/attendance'), [axel, bodo].map((participantId) => ({ participantId, present: true, mode: 'room', untilItemId: o.items.plain })));
    const add = async (title: string) => (await call<{ id: string }>('chair', 'POST', m('/items'), { title, goal: 'resolution' })).body.id;
    const first = await add('Sommerfest');
    expect((await load()).attendance.find((a) => a.participantId === axel)).toMatchObject({ present: true, untilItemId: o.items.plain });
    expect(item(await load(), first)).toMatchObject({ voters: 5 });
    // Axel comes back: he is there for everything that follows, Bodo is not.
    await call('chair', 'PUT', m('/attendance'), [{ participantId: axel, present: true, mode: 'room', untilItemId: null }]);
    const second = await add('Kantine');
    expect(item(await load(), second)).toMatchObject({ voters: 6, absences: [{ participantId: bodo, reason: 'left' }] });
  });

  it('leaves out a member the case is about, also when it comes later, and lets them vote only with a reason', async () => {
    const paul = seats[6]!;
    const mandate = (await db.selectFrom('participant').select('mandate_id').where('id', '=', paul).executeTakeFirstOrThrow()).mandate_id!;
    await db.updateTable('council_case').set({ affected_mandate_id: mandate }).where('id', '=', o.caseId).execute();
    // Named as the person of the case, not as "affected".
    const self = await o.addCase(3, o.today, { person_id: (await db.selectFrom('mandate').select('person_id').where('id', '=', mandate).executeTakeFirstOrThrow()).person_id });
    await open();
    const away = { voters: 6, affectedIds: [paul], ownCaseIds: [], absences: [{ participantId: paul, reason: 'affected' }] };
    expect(item(await load(), o.items.hiring)).toMatchObject(away);
    const added = (await call<{ itemId: string }>('chair', 'POST', `/cases/${self}/agenda`, { meetingId: o.meetingId })).body.itemId;
    expect(item(await load(), added)).toMatchObject({ ...away, ownCaseIds: [paul] });
    // The own case: no reason opens the vote.
    expect((await call('chair', 'PUT', `/agenda-items/${added}/absences`, { absences: [], note: 'Wird für die Beschlussfähigkeit gebraucht.' })).type).toBe('voter-own-case');
    expect((await vote(o.items.hiring, 4, 3)).type).toBe('votes-exceed-present');

    const put = (body: object, who: Who = 'chair') => call(who, 'PUT', `/agenda-items/${o.items.hiring}/absences`, body);
    expect((await put({ absences: [] })).type).toBe('voter-affected');
    expect((await put({ absences: [] }, 'office')).type).toBe('cases-closed');
    expect(item((await put({ absences: [], note: 'Der Fall betrifft nur seinen Namensvetter.' })).body, o.items.hiring)).toMatchObject({ voters: 7, affectedNote: 'Der Fall betrifft nur seinen Namensvetter.' });
    expect((await vote(o.items.hiring, 4, 3)).body).toMatchObject({ present: 7, adopted: true });
    // The office learns neither who it is nor why somebody is away.
    const seen = item(await load('office'), o.items.hiring);
    expect(seen).toMatchObject({ affectedIds: [], ownCaseIds: [], affectedNote: null, voters: 7 });
    expect(item(await load('office'), added).absences).toEqual([]);
  });

  it('counts votes of the JAV only for those who are listed as there', async () => {
    await db.transaction().execute(async (tx) => {
      const { sql } = await import('kysely');
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('agenda_item').set({ jav_votes: true }).where('id', '=', o.items.plain).execute();
    });
    await open();
    const jav = (present: number) => ({ jav: { present, yes: present, no: 0, abstained: 0 } });
    expect((await vote(o.items.plain, 3, 4, 0, jav(99))).type).toBe('jav-not-listed');
    const guest = (await db.insertInto('participant').values({ organization_id: o.organizationId, meeting_id: o.meetingId, role: 'guest', guest_kind: 'jav', guest_name: 'Jana Muster' }).returning('id').executeTakeFirstOrThrow()).id;
    expect((await vote(o.items.plain, 3, 4, 0, jav(1))).type).toBe('jav-not-listed');
    await call('chair', 'PUT', m('/attendance'), there([guest]));
    expect((await vote(o.items.plain, 4, 3, 0, jav(1))).body).toMatchObject({ adopted: true, jav: { present: 1, yes: 1 } });
  });

  it('asks everybody before a vote on a supplement that came too late', async () => {
    await db.updateTable('council_settings').set({ invite_days: 7 }).execute();
    const added = (await call<{ id: string }>('chair', 'POST', m('/items'), { title: 'Dienstplan', goal: 'resolution' })).body.id;
    expect((await call('chair', 'POST', m('/invitation'), { byHand: [...seats, o.participants.standIn, o.participants.guest] })).status).toBe(200);
    const checks = (await call<{ gaps: { key: string; itemId?: string }[] }>('chair', 'GET', m('/checks'))).body.gaps;
    expect(checks).toContainEqual(expect.objectContaining({ key: 'item_late', itemId: added }));
    await open();
    expect(item(await load(), added)).toMatchObject({ announced: true, late: true, admitted: false, addedOn: o.today });
    expect((await vote(added, 7, 0)).type).toBe('item-not-announced');
    await call('chair', 'PUT', `/agenda-items/${added}/admission`, { yes: 7, present: 7 });
    expect((await vote(added, 7, 0)).status).toBe(201);
    // What the first invitation named needs no such vote.
    expect((await call('chair', 'PUT', `/agenda-items/${o.items.plain}/admission`, { yes: 7, present: 7 })).type).toBe('agenda-admitted');
  });

  it('does not open for a council whose term is over', async () => {
    await db.transaction().execute(async (tx) => {
      const { sql } = await import('kysely');
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('council_term').set({ ended_on: addDays(o.today, -1) }).where('id', '=', o.termId).execute();
      // The chair was elected again, so the new mandate still opens the old council's meeting.
      const org = { organization_id: o.organizationId };
      const term = await tx.insertInto('council_term').values({ ...org, seats: 7, election: 'lists', starts_on: o.today, regular_end_on: addDays(o.today, 1400), active: true }).returning('id').executeTakeFirstOrThrow();
      const again = await tx.insertInto('mandate').values({ ...org, term_id: term.id, person_id: o.people.chair, kind: 'member', list_label: 'A', list_place: 1, starts_on: o.today }).returning('id').executeTakeFirstOrThrow();
      await tx.updateTable('council_office').set({ ends_on: addDays(o.today, -1) }).where('ends_on', 'is', null).execute();
      await tx.insertInto('council_office').values({ ...org, mandate_id: again.id, office: 'chair', starts_on: o.today }).execute();
    });
    expect((await call('chair', 'POST', m('/session'), { begunAt: '13:00' })).type).toBe('term-over');
  });

  it('refuses votes without a quorum, more votes than people, and attendance below the votes', async () => {
    await open();
    expect((await vote(o.items.plain, 3, 0)).type).toBe('no-quorum');
    expect((await vote(o.items.plain, 8, 0)).type).toBe('votes-exceed-present');
    const r = await vote(o.items.plain, 4, 2, 1);
    expect((await call('chair', 'PUT', `/agenda-items/${o.items.plain}/absences`, { absences: [{ participantId: seats[4], reason: 'affected' }] })).type).toBe('votes-exceed-present');
    // Correction before the signature; the database counts again.
    const fixed = await call<Resolution>('chair', 'PATCH', `/resolutions/${r.body.id}`, { yes: 3, no: 3 }, `"${r.body.version}"`);
    expect(fixed).toMatchObject({ status: 200, body: { adopted: false } });
    expect((await call('chair', 'PATCH', `/resolutions/${r.body.id}`, { yes: 4, no: 2 }, `"${r.body.version}"`)).status).toBe(412);
    expect((await vote(o.items.other, 3, 3, 1, { jav: { present: 3, yes: 3, no: 0, abstained: 0 } })).type).toBe('jav-no-vote');
  });

  it('keeps an attendance table that two people edit at once, and refuses video that nobody planned', async () => {
    await open();
    const { version } = await load();
    const put = (id: string) => call('chair', 'PUT', m('/attendance'), there([id], false), `"${version}"`);
    expect((await Promise.all([put(seats[5]!), put(seats[6]!)])).map((r) => r.status).sort()).toEqual([200, 412]);
    expect((await call('chair', 'PUT', m('/attendance'), [{ participantId: seats[0], present: true, mode: 'remote' }])).type).toBe('remote-not-planned');
  });
});

describe('reading', () => {
  it('gives the office without cases numbers and results, but nothing written about a case', async () => {
    await open();
    await vote(o.items.hiring, 5, 1, 1, { wording: `Zustimmung zu ${EMPLOYEE.last} verweigert` });
    await vote(o.items.plain, 7, 0);
    const s = await load('office');
    expect(s.whole).toBe(false);
    // The stand-in sits there for the item of a case: for whom, and why, is not for the office.
    expect(s.attendance.find((a) => a.participantId === o.participants.standIn)).toMatchObject({ standsFor: null });
    expect((await call('office', 'PATCH', m('/minutes'), { general: 'Überschrieben' })).type).toBe('cases-closed');
    expect((await call('office', 'PATCH', m('/minutes'), { endedAt: '14:05' })).status).toBe(200);
    expect(item(s, o.items.hiring)).toMatchObject({ restricted: true, case: null, proposal: null, resolutions: [{ wording: null, adopted: true, yes: 5 }] });
    expect(item(s, o.items.plain).resolutions[0]!.wording).toBe('Der Betriebsrat stimmt zu.');
    const list = await call<{ items: Resolution[] }>('office', 'GET', '/resolutions');
    expect(JSON.stringify([s, list.body])).not.toContain(EMPLOYEE.last);
    expect((await call('office', 'POST', m('/minutes/print'))).type).toBe('cases-closed');
    expect((await call('office', 'GET', m(`/minutes/excerpt.pdf?itemIds=${o.items.plain}`))).status).toBe(200);
    expect((await call('office', 'GET', m(`/minutes/excerpt.pdf?itemIds=${o.items.hiring}`))).type).toBe('cases-closed');
    expect(item(await load('officeCases'), o.items.hiring).resolutions[0]!.wording).toContain(EMPLOYEE.last);
  });

  it('lists own and taken-over resolutions, newest first, page by page', async () => {
    await open();
    for (const i of [o.items.hiring, o.items.other, o.items.plain]) await vote(i, 7, 0);
    const run = await db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'resolutions', file_name: 'alt.csv', rows_encrypted: 'v1:x' }).returning('id').executeTakeFirstOrThrow();
    const { encrypt } = await import('../../../src/server/crypto.ts');
    await db.insertInto('old_resolution').values([{ held_on: '2025-03-04', topic: 'Kantine', number: '12/25' }, { held_on: null, topic: null, number: null }].map((r) => ({ ...r, organization_id: o.organizationId, import_id: run.id, wording_encrypted: encrypt('Alter Wortlaut'), votes_text: 'einstimmig', result_text: 'angenommen' }))).execute();
    type Page = { items: Resolution[]; next: string | null };
    const seen: Resolution[] = [];
    let next: string | null = '';
    while (next !== null) {
      const p: Page = (await call<Page>('member', 'GET', `/resolutions?limit=2${next && `&cursor=${next}`}`)).body;
      seen.push(...p.items);
      next = p.next;
    }
    expect(seen.map((r) => r.number)).toEqual([`${o.year}/003`, `${o.year}/002`, `${o.year}/001`, '12/25', '']);
    expect(seen[3]).toMatchObject({ imported: true, votesText: 'einstimmig', adopted: null });
    const find = async (q: string) => (await call<Page>('member', 'GET', `/resolutions?${q}`)).body.items.length;
    expect([await find('topic=kantine'), await find('year=2025'), await find(`year=${o.year}`), await find('topic=100%25')]).toEqual([1, 1, 3, 0]);
    expect((await call<Page>('office', 'GET', '/resolutions')).body.items).toHaveLength(3);
    expect((await call('member', 'GET', '/resolutions?cursor=x')).status).toBe(400);
  });
});

describe('suspension, line 8', () => {
  it('rests for a week beside an unchanged period, and the second vote waits for its end', async () => {
    await open();
    const first = (await vote(o.items.hiring, 5, 1, 1)).body;
    const rejected = (await vote(o.items.other, 3, 3, 1)).body;
    const suspend = (id: string, on: string, who: Who = 'chair') => call<Resolution>(who, 'PUT', `/resolutions/${id}/suspension`, { by: 'sbv', on });
    const last = item(await load(), o.items.hiring).case!.periods[0]!.endsOn;
    expect((await suspend(first.id, o.today, 'member')).type).toBe('forbidden');
    expect((await suspend(first.id, addDays(o.today, 1))).status).toBe(422);
    expect((await suspend(rejected.id, o.today)).type).toBe('resolution-suspended');
    await moveMeeting(ctx, o, -8);
    expect((await suspend(first.id, o.today)).type).toBe('suspension-day');
    const s = await suspend(first.id, addDays(o.today, -7));
    expect(s.body.suspension).toMatchObject({ by: 'sbv', restsUntil: addDays(o.today, -1), caseEndsOn: last });
    expect(item(await load(), o.items.hiring).case!.periods[0]!.endsOn).toBe(last);

    // Today's meeting votes on it again; one on the last day of the rest may not.
    const org = { organization_id: o.organizationId };
    const again = async (heldOn: string) => {
      const g = await db.insertInto('meeting').values({ ...org, term_id: o.termId, held_on: heldOn, starts_at: '10:00', place: 'BR-Büro' }).returning('id').executeTakeFirstOrThrow();
      const i = await db.insertInto('agenda_item').values({ ...org, meeting_id: g.id, position: 1, title: 'Erneut', goal: 'resolution', case_id: o.caseId, announced_at: new Date() }).returning('id').executeTakeFirstOrThrow();
      const mandates = await db.selectFrom('participant').select('mandate_id').where('id', 'in', seats).execute();
      await db.insertInto('participant').values(mandates.map((x) => ({ ...org, meeting_id: g.id, mandate_id: x.mandate_id, role: 'member' as const, present: true, mode: 'room' as const }))).execute();
      await db.insertInto('minutes').values({ ...org, meeting_id: g.id }).execute();
      return { itemId: i.id, meetingId: g.id };
    };
    const early = await again(addDays(o.today, -1)), now = await again(o.today);
    expect((await vote(early.itemId, 2, 5, 0, { confirmsId: first.id })).type).toBe('still-resting');
    expect(item((await call('chair', 'GET', `/meetings/${early.meetingId}/minutes`)).body, early.itemId).again).toEqual([{ id: first.id, number: first.number, needsAgreement: true }]);
    expect(item((await call('chair', 'GET', `/meetings/${now.meetingId}/minutes`)).body, now.itemId).again).toEqual([{ id: first.id, number: first.number, needsAgreement: false }]);
    const second = await vote(now.itemId, 2, 5, 0, { confirmsId: first.id });
    expect(second.body).toMatchObject({ adopted: false, confirmsId: first.id });
    const old = (await call<{ items: Resolution[] }>('chair', 'GET', '/resolutions')).body.items.find((r) => r.id === first.id)!;
    expect(old.replacedById).toBe(second.body.id);
    // No new letter from the old one (the letters are l2's; the rule is in the database).
    await expect(db.insertInto('case_reply').values({ ...org, case_id: o.caseId, kind: 'refuse', resolution_id: first.id, grounds: [3], reasons_encrypted: 'v1:x', written_on: o.today }).execute()).rejects.toMatchObject({ constraint: 'resolution_replaced' });
  });
});

describe('minutes, line 7', () => {
  const sign = (body: object = {}, who: Who = 'chair') => call(who, 'PUT', m('/minutes/signature'), { signedOn: o.today, chairId: o.mandates.chair, secondId: o.mandates.member, originalPlace: 'Ordner Sitzungen', ...body });

  it('says what is missing, prints, notes the signatures for the current print only, and is then closed', async () => {
    await open();
    expect((await load()).gaps).toEqual(['attendance', 'ended_at', 'item_without_result']);
    for (const i of [o.items.hiring, o.items.other]) await vote(i, 5, 1, 1);
    await call('chair', 'PUT', `/agenda-items/${o.items.plain}/result`, { text: 'Vertagt.' });
    await call('chair', 'PUT', m('/attendance'), there([o.participants.guest]));
    expect((await call('chair', 'PATCH', m('/minutes'), { endedAt: '14:05', general: 'Gäste begrüßt' })).body.gaps).toEqual([]);

    expect((await sign()).type).toBe('not-printed');
    const print = await call('chair', 'POST', m('/minutes/print'));
    expect(print.headers['content-type']).toBe('application/pdf');
    expect(print.raw.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await load()).print).toMatchObject({ no: 1, current: true });

    await call('chair', 'PATCH', m('/minutes'), { general: 'Gäste begrüßt, Protokoll genehmigt' });
    expect((await load()).print!.current).toBe(false);
    expect((await sign()).type).toBe('print-outdated');
    await call('chair', 'POST', m('/minutes/print'));

    expect((await sign({ secondId: o.mandates.chair })).status).toBe(400);
    expect((await sign({ chairId: o.mandates.member, secondId: o.mandates.chair })).type).toBe('signer-unsuitable');
    expect((await sign({ secondId: o.mandates.substitute })).type).toBe('signer-unsuitable');
    expect((await sign({ signedOn: addDays(o.today, 1) })).type).toBe('minutes-day');
    expect((await sign({}, 'member')).type).toBe('forbidden');
    expect((await sign()).body.signature).toMatchObject({ on: o.today, originalPlace: 'Ordner Sitzungen' });

    const r = (await load()).items[0]!.resolutions[0]!;
    for (const res of [
      await call('chair', 'PATCH', m('/minutes'), { general: 'x' }), await call('chair', 'PATCH', `/resolutions/${r.id}`, { yes: 6 }), await call('chair', 'PUT', m('/attendance'), there(seats)),
      await vote(o.items.plain, 7, 0), await call('chair', 'POST', m('/minutes/print')), await call('chair', 'PUT', `/agenda-items/${o.items.plain}/result`, { text: 'x' }),
    ]) expect(res).toMatchObject({ status: 409, type: 'record-signed' });

    const note = await call('member', 'POST', m('/minutes/notes'), { kind: 'objection', raisedBy: 'Bodo Muster', raisedOn: o.today, text: 'Ich habe mit Nein gestimmt.' });
    expect(note.status).toBe(201);
    expect(await load()).toMatchObject({ notes: [{ raisedBy: 'Bodo Muster', kind: 'objection' }], general: 'Gäste begrüßt, Protokoll genehmigt', signature: { on: o.today } });
  });

  it('puts every part on the paper, and only what is printed counts for the fingerprint', async () => {
    await open();
    await vote(o.items.hiring, 5, 1, 1);
    const actor = { organizationId: o.organizationId, userId: o.users.chair, kind: 'user' as const, grants: [{ builtinKey: 'member', permissions: { cases: 'read' }, restricted: [] }] } as unknown as Parameters<typeof paperFor>[1];
    const { paper, hash } = await paperFor(db, actor, o.meetingId);
    expect(paper).toMatchObject({ council: 'Betriebsrat Beispielwerk', begunAt: '13:00', base: 7 });
    expect(paper.items[0]).toMatchObject({ position: 1, resolutions: [{ number: `${o.year}/001`, wording: 'Der Betriebsrat stimmt zu.', yes: 5, no: 1, abstained: 1, present: 7, adopted: true }] });
    expect(paper.items[0]!.silent[0]).toMatchObject({ word: 'yes', voice: 'silent' });
    await call('chair', 'POST', m('/minutes/notes'), { kind: 'addendum', raisedBy: 'Otto', raisedOn: o.today, text: 'Nachtrag' });
    expect((await paperFor(db, actor, o.meetingId)).hash).toBe(hash);
    // The word fills up from day to day; the paper shows the day of the meeting, so it does not go out of date overnight.
    await db.updateTable('person').set({ last_name: 'Neuname' }).where('id', '=', o.people.member).execute();
    expect((await paperFor(db, actor, o.meetingId)).hash).not.toBe(hash);
  });

  it('takes the confirmation of a remote member once, from themselves, and names it as missing until then', async () => {
    await db.transaction().execute(async (tx) => {
      const { sql } = await import('kysely');
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('meeting').set({ remote_allowed: true, remote_until: o.today }).where('id', '=', o.meetingId).execute();
    });
    await open();
    const confirm = (who: Who) => call(who, 'PUT', m('/confirmation'), { text: 'Ich habe per Video teilgenommen.' });
    expect((await confirm('member')).type).toBe('not-remote');
    const s = await call('chair', 'PUT', m('/attendance'), [{ participantId: o.participants.member, present: true, mode: 'remote' }]);
    expect(s.body.gaps).toContain('confirmation');
    expect((await confirm('chair')).type).toBe('not-remote');
    expect(await confirm('member')).toMatchObject({ status: 200, body: { own: true, confirmation: 'Ich habe per Video teilgenommen.' } });
    expect((await confirm('member')).type).toBe('confirmation-fixed');
    expect((await load()).gaps).not.toContain('confirmation');

    // Käthe wrote an e-mail: whoever keeps the minutes enters it, and nothing is signed before.
    await call('chair', 'PUT', m('/attendance'), [...there([o.participants.guest]), { participantId: o.participants.deputy, present: true, mode: 'remote' }]);
    await call('chair', 'POST', m('/minutes/print'));
    expect((await sign()).type).toBe('minutes-incomplete');
    const enter = (who: Who) => call(who, 'PUT', m('/confirmation'), { participantId: o.participants.deputy, text: 'Ich war per Video dabei. Käthe' });
    expect((await enter('guest')).type).toBe('forbidden');
    expect((await enter('office')).status).toBe(200);
    await call('chair', 'POST', m('/minutes/print'));
    expect((await sign()).status).toBe(200);
  });

  it('keeps the scan of the signed paper, for readers of cases only when it holds one', async () => {
    await open();
    await call('chair', 'PUT', m('/attendance'), there([o.participants.guest]));
    const upload = (type: string) => app.inject({ method: 'POST', url: `/api/v1${m('/minutes/files')}`, headers: { cookie: o.cookies.chair, 'content-type': 'application/octet-stream', 'x-file-name': 'scan.pdf', 'x-file-type': type }, payload: Buffer.from('%PDF-1.7 Scan') });
    expect((await upload('application/pdf')).json().type).toContain('not-signed');
    await call('chair', 'POST', m('/minutes/print'));
    expect((await sign()).status).toBe(200);
    expect((await upload('text/html')).statusCode).toBe(415);
    const file = await upload('application/pdf');
    expect(file.statusCode).toBe(201);
    const url = m(`/minutes/files/${file.json().id}`);
    expect((await call('member', 'GET', url)).raw.toString()).toBe('%PDF-1.7 Scan');
    expect((await call('office', 'GET', url)).type).toBe('cases-closed');
    expect((await load()).scan).toHaveLength(1);
    expect((await load('office')).scan).toEqual([]);
  });

  it('writes no wording, name or note into the audit log', async () => {
    await open();
    await vote(o.items.hiring, 5, 1, 1, { wording: `Zustimmung zu ${EMPLOYEE.last} verweigert` });
    await call('chair', 'PATCH', m('/minutes'), { general: 'Geheimer Text' });
    await call('chair', 'POST', m('/minutes/notes'), { kind: 'objection', raisedBy: 'Bodo Muster', raisedOn: o.today, text: 'Geheimer Einwand' });
    const log = JSON.stringify(await db.selectFrom('audit_event').selectAll().execute());
    expect(log).toContain('resolution.created');
    for (const word of [EMPLOYEE.last, 'Geheimer', 'Bodo']) expect(log).not.toContain(word);
  });
});
