import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../../../src/shared/dates.ts';
import type { CouncilPage, Mandate } from '../../../src/shared/br/council.ts';
import { proposeStandIn } from '../../../src/server/br/standIn.ts';
import { extensions } from '../../../src/server/extensions.ts';
import { Problem } from '../../../src/server/http/problem.ts';
import { setMailer } from '../../../src/server/mail/transport.ts';
import { loadGrants } from '../../../src/server/policy.ts';
import { acceptInvite, client, reset, testApp } from '../../helpers.ts';
import { exampleCouncil, type ExampleCouncil, type Who } from '../fixtures.ts';

/** Members, offices, terms, accounts, absences and stand-ins through the routes. Who may call them: attacks.test.ts. */
const ctx = await testApp();
const { db, app } = ctx;
afterAll(() => ctx.close());

let o: ExampleCouncil, chair: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
  chair = o.as('chair');
});
const day = (n: number) => addDays(o.today, n);
const type = (r: { body: { type?: string } }) => r.body.type?.split('/').at(-1);
const council = async () => (await chair.get('/council')).body as CouncilPage;
const add = async (lastName: string, more: object = {}) => {
  const r = await chair.post('/mandates', { termId: o.termId, person: { lastName, firstName: 'Kim' }, kind: 'member', startsOn: o.today, ...more });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as Mandate;
};
/** The rest of the worked example, from today on because Fred had a seat until yesterday: Paul, Axel and Bodo with seats, Gerd as substitute on list C. */
const fill = async () => ({
  paul: await add('Paul', { listLabel: 'A', listPlace: 4, gender: 'm' }), axel: await add('Axel', { listLabel: 'B', listPlace: 2, gender: 'm' }),
  bodo: await add('Bodo', { listLabel: 'C', listPlace: 1, gender: 'm' }), gerd: await add('Gerd', { listLabel: 'C', listPlace: 2, gender: 'm', kind: 'substitute' }),
});
const roles = async (who: Who) => (await loadGrants(db, o.users[who])).map((g) => g.builtinKey).sort();
/** The day the database believes in: everything in the council follows from dates. */
const pretend = (n: number, work: () => Promise<unknown>) => sql`create or replace function br_today(org uuid) returns date language sql stable as ${sql.raw(`$$ select (now() at time zone time_zone)::date + ${n} from organization where id = org $$`)}`.execute(db)
  .then(work).finally(() => sql`create or replace function br_today(org uuid) returns date language sql stable as $$ select (now() at time zone time_zone)::date from organization where id = org $$`.execute(db));

describe('members and seats', () => {
  it('shows members, offices, accounts, free seats and what the law asks for', async () => {
    const c = await council();
    expect(c).toMatchObject({ freeSeats: 3, minorityCount: 2, next: null, term: { seats: 7, active: true } });
    expect(c.hints).toEqual(['free_seats']);
    expect(c.mandates.filter((m) => m.office).map((m) => [m.person.name, m.office, m.account])).toEqual([['Erika Mustermann', 'chair', 'active'], ['Käthe Muster', 'deputy', 'active']]);
    await fill();
    expect(await council()).toMatchObject({ freeSeats: 0, hints: [] });
    await db.updateTable('mandate').set({ gender: 'm' }).where('id', '=', o.mandates.member).execute();
    await db.updateTable('app_user').set({ password_hash: null }).where('id', '=', o.users.deputy).execute();
    expect((await council()).hints).toEqual(['minority_below_minimum', 'no_deputy_account']);
  });

  it('refuses an eighth member and a place given twice, and a mandate before the term', async () => {
    const { bodo } = await fill();
    const eighth = { termId: o.termId, person: { lastName: 'Acht' }, kind: 'member', startsOn: o.today };
    expect(type(await chair.post('/mandates', eighth))).toBe('mandate-seats');
    expect(type(await chair.post('/mandates', { ...eighth, kind: 'substitute', listLabel: 'A', listPlace: 5 }))).toBe('mandate-place');
    expect(type(await chair.post('/mandates', { ...eighth, kind: 'substitute', startsOn: '2026-04-30' }))).toBe('mandate-before-term');
    expect(type(await chair.post('/mandates', { ...eighth, kind: 'substitute', person: { id: bodo.person.id } }))).toBe('mandate-once');
    // A refusal leaves no person behind.
    expect(await db.selectFrom('person').select('id').where('last_name', '=', 'Acht').execute()).toEqual([]);
  });

  it('keeps list, votes and gender only where they decide who follows', async () => {
    const sbv = await add('Sam', { kind: 'jav', listLabel: 'A', listPlace: 9, votes: 3, gender: 'f' });
    expect(sbv).toMatchObject({ listLabel: null, listPlace: null, votes: null, gender: null });
    const m = (await council()).mandates.find((x) => x.id === o.mandates.member)!;
    const stale = await app.inject({ method: 'PATCH', url: `/api/v1/mandates/${m.id}`, headers: { cookie: o.cookies.chair, 'if-match': '"alt"' }, payload: { votes: 12 } });
    expect(stale.statusCode).toBe(412);
    expect((await chair.patch(`/mandates/${m.id}`, { votes: 12 })).body).toMatchObject({ votes: 12, listLabel: 'A' });
  });

  it('opens the office only with the day of a resolution, personnel cases with a second one', async () => {
    const office = { kind: 'office', startsOn: o.today };
    expect(type(await chair.post('/mandates', { termId: o.termId, person: { lastName: 'Ohne' }, ...office }))).toBe('mandate-office');
    expect(type(await chair.post('/mandates', { termId: o.termId, person: { lastName: 'Morgen' }, ...office, allowedOn: day(1) }))).toBe('resolution-in-future');
    expect(type(await chair.patch(`/mandates/${o.mandates.member}`, { allowedOn: o.today }))).toBe('mandate-office');
    expect(await roles('office')).toEqual(['office']);
    expect((await o.as('office').get('/cases')).status).toBe(403);
    expect((await chair.patch(`/mandates/${o.mandates.office}`, { casesAllowedOn: o.today })).status).toBe(200);
    expect(await roles('office')).toEqual(['office_cases']);
    await chair.patch(`/mandates/${o.mandates.office}`, { casesAllowedOn: null });
    expect(await roles('office')).toEqual(['office']);
  });

  it('ends a mandate and lets the next place move up, and nobody runs anything at midnight', async () => {
    const { bodo, gerd } = await fill();
    const end = await chair.post(`/mandates/${bodo.id}/end`, { lastDay: day(9), reason: 'Verlässt den Betrieb' });
    expect(end.body).toMatchObject({ mandate: { endsOn: day(9) }, moveUp: { candidate: { mandateId: gerd.id, rule: 'next_on_list' }, byHand: null } });
    // Bodo's seat is taken up to his last day.
    expect(type(await chair.post(`/mandates/${gerd.id}/move-up`, { from: day(9), reason: 'Nächster Platz' }))).toBe('mandate-seats');
    const up = await chair.post(`/mandates/${gerd.id}/move-up`, { from: day(10), reason: 'Nächster Platz' });
    expect(up.body).toMatchObject({ ended: { kind: 'substitute', endsOn: day(9) }, member: { kind: 'member', listLabel: 'C', listPlace: 2, startsOn: day(10), endsOn: null } });
    const now = () => council().then((c) => c.mandates.filter((m) => m.kind === 'member' && m.startsOn <= day(0) && (!m.endsOn || m.endsOn >= o.today)).length);
    expect(await now()).toBe(7);
    await pretend(10, async () => expect(await council()).toMatchObject({ freeSeats: 0 }));
    expect(type(await chair.post(`/mandates/${up.body.member.id}/move-up`, { from: day(12), reason: 'Nochmal' }))).toBe('not-a-substitute');
    const log = await db.selectFrom('audit_event').select(['action', 'diff']).where('entity_type', '=', 'mandate').orderBy('id', 'desc').limit(2).execute();
    expect(log.map((e) => e.action)).toEqual(['mandate.moved_up', 'mandate.ended']);
    expect(JSON.stringify(log)).not.toMatch(/Bodo|Gerd|Verlässt|Nächster/);
  });

  it('says so when moving up has to be decided by hand', async () => {
    const { axel } = await fill();
    expect((await chair.post(`/mandates/${o.mandates.member}/end`, { lastDay: o.today, reason: 'Amt niedergelegt' })).body.moveUp).toMatchObject({ candidate: null, byHand: 'minority_minimum' });
    expect((await chair.post(`/mandates/${axel.id}/end`, { lastDay: o.today, reason: 'Amt niedergelegt' })).body.moveUp).toMatchObject({ byHand: 'list_used_up' });
    expect((await chair.post(`/mandates/${o.mandates.guest}/end`, { lastDay: o.today, reason: 'Neuwahl der SBV' })).body.moveUp).toBeNull();
    expect(type(await chair.post(`/mandates/${o.mandates.former}/end`, { lastDay: o.today, reason: 'Nochmal' }))).toBe('mandate-ended');
  });
});

describe('offices and the last chair', () => {
  it('hands an office on: the former holder and another office of the same person end the day before', async () => {
    const r = await chair.post('/council-offices', { mandateId: o.mandates.deputy, office: 'chair', startsOn: day(3) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.map((x: { office: string; mandateId: string; startsOn: string; endsOn: string | null }) => [x.office, x.mandateId, x.startsOn, x.endsOn])).toEqual([
      ['chair', o.mandates.chair, '2026-05-01', day(2)], ['chair', o.mandates.deputy, day(3), null], ['deputy', o.mandates.deputy, '2026-05-01', day(2)],
    ]);
    expect(await roles('chair')).toEqual(['admin', 'member']);
    await pretend(3, async () => {
      expect(await roles('chair')).toEqual(['member']);
      expect(await roles('deputy')).toEqual(['admin', 'member']);
    });
    // Changed their mind before it began: the entry for later goes, the history stays.
    expect((await chair.post('/council-offices', { mandateId: o.mandates.member, office: 'chair', startsOn: day(3) })).body).toHaveLength(3);
    expect(type(await chair.post('/council-offices', { mandateId: o.mandates.member, office: 'chair', startsOn: day(5) }))).toBe('office-one-holder');
    expect(type(await chair.post('/council-offices', { mandateId: o.mandates.deputy, office: 'deputy', startsOn: '2026-04-30' }))).toBe('office-needs-member');
    expect(type(await chair.post('/council-offices', { mandateId: o.mandates.substitute, office: 'deputy', startsOn: day(5) }))).toBe('office-needs-member');
  });

  it('never leaves a day without a chair or deputy who can sign in, whichever way the last one goes', async () => {
    await fill();
    // Käthe is locked: Otto is the last one.
    expect((await chair.patch(`/users/${o.users.deputy}`, { status: 'disabled' })).status).toBe(200);
    const nobody = (await add('Neu', { kind: 'substitute' })).id;
    const last = [
      () => chair.post(`/mandates/${o.mandates.chair}/end`, { lastDay: day(30), reason: 'Ruhestand' }),
      () => chair.post('/council-offices', { mandateId: o.mandates.absent, office: 'chair', startsOn: day(1) }),
    ];
    await db.updateTable('app_user').set({ password_hash: null }).where('id', '=', o.users.absent).execute();
    for (const go of last) expect(type(await go())).toBe('last-admin');
    expect((await chair.post(`/mandates/${nobody}/end`, { lastDay: o.today, reason: 'Irrtum' })).status).toBe(200);
    // With Käthe back Otto may go, but then she cannot be locked and cannot go.
    await chair.patch(`/users/${o.users.deputy}`, { status: 'active' });
    expect((await last[0]!()).status).toBe(200);
    expect(type(await chair.patch(`/users/${o.users.deputy}`, { status: 'disabled' }))).toBe('last-admin');
    expect(type(await chair.post(`/mandates/${o.mandates.deputy}/end`, { lastDay: day(40), reason: 'Ruhestand' }))).toBe('last-admin');
    expect((await council()).mandates.find((m) => m.id === o.mandates.deputy)!.endsOn).toBeNull();
  });

  it('holds when two go at the same moment', async () => {
    const both = await Promise.all([o.mandates.chair, o.mandates.deputy].map((id) => chair.post(`/mandates/${id}/end`, { lastDay: day(5), reason: 'Ruhestand' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});

describe('terms', () => {
  const NEXT = { seats: 3, election: 'persons', minorityGender: 'f', minorityMin: 0, startsOn: '2030-06-01', regularEndOn: '2034-05-31' };
  const prepare = async () => {
    const t = await chair.post('/council-terms', NEXT);
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const seat = async (person: object) => (await chair.post('/mandates', { termId: t.body.id, person, kind: 'member', startsOn: NEXT.startsOn })).body as Mandate;
    return { id: t.body.id as string, lena: await seat({ id: o.people.member }), neu: await seat({ lastName: 'Neu', firstName: 'Nora' }) };
  };

  it('are prepared without giving rights, once', async () => {
    const { lena } = await prepare();
    expect(type(await chair.post('/council-terms', NEXT))).toBe('next-term-exists');
    expect(await council()).toMatchObject({ next: { active: false, seats: 3 }, nextMandates: [{ account: 'active' }, { account: 'none' }] });
    expect(type(await chair.post('/council-offices', { mandateId: lena.id, office: 'chair', startsOn: NEXT.startsOn }))).toBe('term-not-active');
    await db.updateTable('mandate').set({ ends_on: o.today }).where('id', '=', o.mandates.member).execute();
    await pretend(1, async () => expect(await roles('member')).toEqual([]));
  });

  it('change hands on the day the chair names, and only to a chair who can sign in', async () => {
    const { id, lena, neu } = await prepare();
    const from = day(20);
    expect(type(await chair.post(`/council-terms/${id}/activate`, { from }))).toBe('last-admin');
    expect(type(await chair.post(`/council-terms/${id}/activate`, { from, chairMandateId: neu.id }))).toBe('last-admin');
    expect(type(await chair.post(`/council-terms/${id}/activate`, { from, chairMandateId: o.mandates.chair }))).toBe('not-found');
    expect(type(await chair.post(`/council-terms/${id}/activate`, { from: '2026-05-01', chairMandateId: lena.id }))).toBe('term-too-early');
    // Planned by the old council for a day of the new one: it is named, so that somebody cancels it.
    const planned = (await chair.post('/meetings', { heldOn: day(25), startsAt: '13:00', place: 'BR-Büro' })).body;
    const r = await chair.post(`/council-terms/${id}/activate`, { from, chairMandateId: lena.id, deputyMandateId: neu.id });
    expect(r.body.meetings).toEqual([{ id: planned.id, heldOn: day(25) }]);
    expect((await chair.get(`/meetings/${planned.id}/checks`)).body).toMatchObject({ complete: false, gaps: expect.arrayContaining([expect.objectContaining({ key: 'term_over' })]) });
    expect(r.body, JSON.stringify(r.body)).toMatchObject({ ended: { endedOn: day(19) }, active: { active: true, startsOn: from } });
    expect((await council()).mandates.filter((m) => m.kind !== 'office' && m.id !== o.mandates.former).every((m) => m.endsOn === day(19))).toBe(true);
    expect(type(await chair.post(`/council-terms/${id}/activate`, { from }))).toBe('term-active');
    expect(await roles('chair')).toEqual(['admin', 'member']);
    await pretend(20, async () => {
      expect(await roles('chair')).toEqual([]);
      expect(await roles('member')).toEqual(['admin', 'member']);
      const next = (await o.as('member').get('/council')).body as CouncilPage;
      expect(next).toMatchObject({ term: { id }, next: null, freeSeats: 1, hints: ['free_seats', 'no_deputy_account'] });
      expect(type(await o.as('member').patch(`/council-terms/${o.termId}`, { seats: 9 }))).toBe('term-ended');
    });
  });

  it('go on after their regular end, and the page says so', async () => {
    await db.updateTable('council_term').set({ regular_end_on: day(-1) }).execute();
    expect((await council()).hints).toContain('term_over');
    expect(await roles('member')).toEqual(['member']);
  });

  it('never have fewer seats than members, and a smaller number needs a reason', async () => {
    const { bodo } = await fill();
    const url = `/council-terms/${o.termId}`;
    expect(type(await chair.patch(url, { seats: 5 }))).toBe('mandate-seats');
    expect(type(await chair.patch(url, { reducedTo: 6 }))).toBe('term-reduced');
    expect(type(await chair.patch(url, { reducedTo: 6, reducedReason: 'Niemand rückt mehr nach' }))).toBe('mandate-seats');
    await chair.post(`/mandates/${bodo.id}/end`, { lastDay: o.today, reason: 'Verlässt den Betrieb' });
    await pretend(1, async () => {
      expect((await chair.patch(url, { reducedTo: 6, reducedReason: 'Niemand rückt mehr nach' })).body).toMatchObject({ reducedTo: 6 });
      expect(await council()).toMatchObject({ freeSeats: 0 });
      expect(type(await chair.post('/mandates', { termId: o.termId, person: { lastName: 'Sieben' }, kind: 'member', startsOn: day(1) }))).toBe('mandate-seats');
    });
    expect(type(await chair.patch(url, { minorityMin: null }))).toBe('term-minority');
  });
});

describe('accounts', () => {
  it('come by invitation with a link that is shown once, and open what the mandate gives', async () => {
    const paul = await add('Paul');
    const r = await chair.post(`/mandates/${paul.id}/account`, { email: 'Paul@Example.org', lang: 'en' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.inviteLink).toMatch(/\/app\/einladung#[\w-]{40,}$/);
    expect((await council()).mandates.find((m) => m.id === paul.id)!.account).toBe('invited');
    // A wrong address before the first sign-in: invite again, the first link is dead.
    const again = await chair.post(`/mandates/${paul.id}/account`, { email: 'paul.neu@example.org' });
    const token = (link: string) => link.split('#')[1]!;
    await expect(acceptInvite(app, token(r.body.inviteLink))).rejects.toThrow();
    const paulClient = client(app, { cookie: await acceptInvite(app, token(again.body.inviteLink)) });
    expect((await paulClient.get('/council/me')).body).toMatchObject({ mandate: { id: paul.id, kind: 'member' }, office: null });
    expect((await paulClient.get('/council')).status).toBe(200);
    expect(type(await chair.post(`/mandates/${paul.id}/account`, { email: 'x@example.org' }))).toBe('already-active');
    expect(await db.selectFrom('app_user').select(['email', 'name']).where('email', 'like', 'paul%').execute()).toEqual([{ email: 'paul.neu@example.org', name: 'Kim Paul' }]);
    expect(JSON.stringify(await db.selectFrom('audit_event').selectAll().where('action', 'like', 'user.%').execute())).not.toMatch(/Paul|example\.org/);
  });

  it('ask the quota first: a refusal leaves no account, no link and no mail', async () => {
    const paul = await add('Paul'), sent: unknown[] = [], asked: string[] = [];
    setMailer({ sendMail: async (m: unknown) => { sent.push(m); return {}; } } as never);
    extensions.push({ name: 'quota', limits: { assertCanAdd: async ({ db, what }) => { asked.push(what); expect(db.isTransaction).toBe(true); throw new Problem(402, 'plan-limit', 'Grenze erreicht.'); } } });
    try { expect((await chair.post(`/mandates/${paul.id}/account`, { email: 'paul@example.org' })).status).toBe(402); } finally { extensions.pop(); setMailer(null); }
    expect(asked).toEqual(['invitation']);
    expect((await council()).mandates.find((m) => m.id === paul.id)!.account).toBe('none');
    expect(sent).toEqual([]);
  });

  it('need a mandate that is not over and an address nobody uses', async () => {
    expect(type(await chair.post(`/mandates/${o.mandates.former}/account`, { email: 'x@example.org' }))).toBe('mandate-ended');
    const gerd = await add('Gerd', { kind: 'substitute' });
    expect((await chair.post(`/mandates/${gerd.id}/account`, { email: 'member@example.org' })).status).toBe(409);
    expect((await council()).mandates.find((m) => m.id === gerd.id)!.account).toBe('none');
  });
});

describe('absences', () => {
  const week = () => ({ startsOn: day(5), endsOn: day(9), reason: 'other' });

  it('are entered by everybody for themselves, by the chair for all', async () => {
    const lena = o.as('member');
    const own = await lena.post('/absences', week());
    expect(own.body).toMatchObject({ mandateId: o.mandates.member, own: true, reason: 'other' });
    expect(type(await lena.post('/absences', { ...week(), mandateId: o.mandates.absent }))).toBe('forbidden');
    expect(type(await lena.post('/absences', { ...week(), startsOn: day(9), endsOn: day(12) }))).toBe('absence-overlap');
    expect(type(await lena.post('/absences', { ...week(), startsOn: day(30), endsOn: day(29) }))).toBe('absence-dates');
    // There is no word for an illness.
    expect((await lena.post('/absences', { ...week(), reason: 'krank' })).status).toBe(400);
    const others = await chair.post('/absences', { ...week(), mandateId: o.mandates.absent });
    expect(others.body).toMatchObject({ name: 'Hanno Muster', own: false });
    // The SBV enters its own too.
    expect((await o.as('guest').post('/absences', week())).body).toMatchObject({ mandateId: o.mandates.guest });
    expect((await lena.get('/absences')).body).toHaveLength(3);
    expect(type(await lena.del(`/absences/${others.body.id}`))).toBe('forbidden');
    expect((await lena.del(`/absences/${own.body.id}`)).status).toBe(204);
    expect((await chair.del(`/absences/${others.body.id}`)).status).toBe(204);
    await pretend(10, async () => expect((await lena.get('/absences')).body).toEqual([]));
  });
});

describe('the stand-in for a meeting', () => {
  const ask = (mandateId: string, itemId?: string) => proposeStandIn(db, o.organizationId, { mandateId, day: o.today, meetingId: o.meetingId, itemId });
  /** The invitation of the example is out already; past the rule that it stays as it is. */
  const unguarded = (work: (tx: typeof db) => Promise<unknown>) => db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await work(tx);
  });

  it('is the one of the worked example, or the facts to decide by hand', async () => {
    const { paul, axel } = await fill();
    await unguarded((tx) => tx.deleteFrom('participant').where('id', '=', o.participants.standIn).execute());
    expect((await ask(o.mandates.absent)).candidate).toEqual({ mandateId: o.mandates.standIn, name: 'Emil Muster', rule: 'next_on_list' });
    expect(await ask(o.mandates.member)).toMatchObject({ candidate: null, byHand: 'minority_minimum' });
    expect(await ask(axel.id)).toMatchObject({ candidate: null, byHand: 'list_used_up' });
    // Emil on leave himself: named and passed over.
    await chair.post('/absences', { mandateId: o.mandates.standIn, startsOn: day(-1), endsOn: day(1), reason: 'leave' });
    expect(await ask(paul.id)).toMatchObject({ candidate: { mandateId: o.mandates.substitute }, passedOver: [{ name: 'Emil Muster', why: 'absent' }] });
  });

  it('is somebody else for one item while Emil already stands in, and nobody for who could come', async () => {
    const { paul } = await fill();
    // The example has Emil invited for one item only; here he stands in for the whole meeting.
    await unguarded((tx) => tx.updateTable('participant').set({ only_item_id: null }).where('id', '=', o.participants.standIn).execute());
    expect(await ask(paul.id, o.items.plain)).toMatchObject({ candidate: { mandateId: o.mandates.substitute, rule: 'next_on_list' }, passedOver: [{ why: 'stands_in_already' }] });
    // Frieda is the employee this case is about.
    await db.updateTable('council_case').set({ person_id: o.people.substitute }).where('id', '=', o.otherCase).execute();
    expect(await ask(paul.id, o.items.other)).toMatchObject({ byHand: 'list_used_up', passedOver: [{ why: 'stands_in_already' }, { why: 'affected' }] });
    await db.updateTable('participant').set({ reply: 'no', reply_reason: 'other', replied_at: new Date() }).where('id', '=', o.participants.standIn).execute();
    expect((await ask(paul.id)).passedOver).toEqual([{ mandateId: o.mandates.standIn, name: 'Emil Muster', why: 'declined' }]);
    await db.updateTable('participant').set({ reply_reason: 'not_prevented' }).where('id', '=', o.participants.absent).execute();
    expect(await ask(o.mandates.absent)).toEqual({ candidate: null, byHand: null, passedOver: [] });
  });
});
