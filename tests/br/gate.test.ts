import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates.ts';
import { caseView } from '../../src/server/br/access.ts';
import { config } from '../../src/server/config.ts';
import { assertChairLeft, lockCouncil } from '../../src/server/br/council.ts';
import { processJobs } from '../../src/server/jobs/worker.ts';
import { loadGrants, type Actor } from '../../src/server/policy.ts';
import { COUNCIL, client, reset, testApp } from '../helpers.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil, moveMeeting, type Who } from './fixtures.ts';

/** Who has which rights on which day, who opens which case, the last chair, and the settings. The routes: attacks.test.ts. */
const ctx = await testApp();
const { db, app } = ctx;
afterAll(() => ctx.close());

let o: ExampleCouncil;
beforeEach(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
});
const actor = async (who: Who, more: Partial<Actor> = {}): Promise<Actor> => ({ kind: 'user', id: o.users[who], userId: o.users[who], name: who, organizationId: o.organizationId, grants: await loadGrants(db, o.users[who]), ...more });
const roles = async (who: Who) => (await loadGrants(db, o.users[who])).map((g) => g.builtinKey).sort();
const status = (p: Promise<unknown>) => p.then(() => 200, (e: { status?: number }) => e.status);

describe('rights follow the mandate', () => {
  it('gives each its role today, and none to a substitute or a former member', async () => {
    expect(await Promise.all((['chair', 'deputy', 'member', 'office', 'officeCases', 'standIn', 'guest', 'substitute', 'former'] as const).map(roles)))
      .toEqual([['admin', 'member'], ['admin', 'member'], ['member'], ['office'], ['office_cases'], ['stand_in'], ['guest'], [], []]);
  });

  it('opens the meeting to a stand-in from the invitation to the end of the day, and never after a refusal', async () => {
    await moveMeeting(ctx, o, 5);
    expect(await roles('standIn')).toEqual(['stand_in']);
    expect((await o.as('standIn').get('/council/me')).body.meetings.map((m: { id: string }) => m.id)).toEqual([o.meetingId]);
    await moveMeeting(ctx, o, -1);
    expect(await roles('standIn')).toEqual([]);
    expect((await o.as('standIn').get('/meetings')).body.type).toMatch(/no-mandate$/);
    expect((await o.as('standIn').get('/council/me')).body.meetings).toEqual([]);
    await moveMeeting(ctx, o, 0);
    await db.updateTable('participant').set({ reply: 'no', reply_reason: 'other', replied_at: new Date() }).where('id', '=', o.participants.standIn).execute();
    expect(await roles('standIn')).toEqual([]);
  });

  it('ends with the last day of the mandate, without anybody running anything', async () => {
    await db.updateTable('mandate').set({ ends_on: o.today, end_reason: 'Austritt' }).where('id', '=', o.mandates.member).execute();
    expect(await roles('member')).toEqual(['member']);
    await db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('mandate').set({ ends_on: addDays(o.today, -1) }).where('id', '=', o.mandates.member).execute();
    });
    expect(await roles('member')).toEqual([]);
    // Signing in still works: the page says why it is empty.
    expect((await o.as('member').get('/auth/me')).status).toBe(200);
    expect((await o.as('member').get('/council/me')).body).toMatchObject({ mandate: null, office: null });
    expect((await o.as('member').get('/persons')).body.type).toMatch(/no-mandate$/);
  });
});

describe('a personnel case', () => {
  const looks = () => db.selectFrom('audit_event').select(['actor_user_id', 'entity_id', 'diff']).where('action', '=', 'case.viewed').execute();

  it('opens to every member and the office with cases, and writes each look down without the name', async () => {
    for (const who of ['chair', 'member', 'officeCases'] as const) expect((await caseView(db, await actor(who), o.caseId)).id, who).toBe(o.caseId);
    const log = await looks();
    expect(log.map((e) => e.actor_user_id).sort()).toEqual([o.users.chair, o.users.member, o.users.officeCases].sort());
    expect(JSON.stringify(log)).not.toContain(EMPLOYEE.last);
  });

  it('opens to a stand-in only for the item they stand in for, until the end of the day', async () => {
    expect(await status(caseView(db, await actor('standIn'), o.caseId))).toBe(200);
    expect(await status(caseView(db, await actor('standIn'), o.otherCase))).toBe(403);
    expect(await status(caseView(db, await actor('standIn', { via: 'token' }), o.caseId))).toBe(403);
    await moveMeeting(ctx, o, -1);
    expect(await status(caseView(db, await actor('standIn'), o.caseId))).toBe(403);
  });

  it('asks a stand-in for the second factor too when the council wants it for cases', async () => {
    await db.updateTable('council_settings').set({ factor_for_cases: true }).execute();
    expect(await caseView(db, await actor('standIn', { mfa: { enrolled: false, required: false, forCases: true } as Actor['mfa'] }), o.caseId).catch((e: { type?: string }) => e.type)).toBe('totp-required');
    const item = (await o.as('standIn').get(`/agenda-items/${o.items.hiring}`)).body;
    expect(JSON.stringify(item)).not.toContain(EMPLOYEE.last);
    expect((await o.as('standIn').get(`/meetings/${o.meetingId}`)).status).toBe(200);
  });

  it('lets nobody without the right remove the item or the meeting of a case, with its papers', async () => {
    const m = (await o.as('chair').post('/meetings', { heldOn: addDays(o.today, 9), startsAt: '13:00', place: 'BR-Büro' })).body.id;
    const { itemId } = (await o.as('chair').post(`/cases/${o.caseId}/agenda`, { meetingId: m })).body;
    for (const path of [`/agenda-items/${itemId}`, `/meetings/${m}`]) expect((await o.as('office').del(path)).status, path).toBe(403);
    expect((await o.as('officeCases').del(`/meetings/${m}`)).status).toBe(204);
  });

  it('keeps a list of cases behind the right to cases too, also for the chair without a second factor', async () => {
    await db.updateTable('council_settings').set({ factor_for_cases: true }).execute();
    const upload = async (layout: string) => (await app.inject({ method: 'POST', url: `/api/v1/imports?layout=${layout}`, headers: { cookie: o.cookies.deputy, 'content-type': 'application/octet-stream', 'x-file-name': 'liste.csv' }, payload: 'Eingang,Vorgang\n15.03.2026,Einstellung' })).json().type as string | undefined;
    expect(await upload('cases')).toMatch(/totp-required$/);
    expect(await upload('council') ?? '').not.toMatch(/totp-required$/);
  });

  it('stops a full export whose starter lost the second factor in between', async () => {
    const enrol = (on: boolean) => db.updateTable('app_user').set({ totp_enabled_at: on ? new Date() : null }).where('id', '=', o.users.chair).execute();
    await db.updateTable('council_settings').set({ factor_for_cases: true }).execute();
    await enrol(true);
    const started = await o.as('chair').post('/exports/full', {});
    expect(started.status, JSON.stringify(started.body)).toBe(202);
    await enrol(false);
    await processJobs(db);
    expect(await db.selectFrom('job').select(['status', 'result_file_id']).where('id', '=', started.body.id).executeTakeFirstOrThrow()).toEqual({ status: 'failed', result_file_id: null });
  });

  it('stays closed to office, guest and former member, whether it exists or not', async () => {
    for (const who of ['office', 'guest', 'substitute', 'former'] as const) for (const id of [o.caseId, o.meetingId]) expect(await status(caseView(db, await actor(who), id)), who).toBe(403);
    expect(await status(caseView(db, await actor('member'), o.meetingId))).toBe(404);
    expect(await looks()).toEqual([]);
  });
});

describe('the last chair', () => {
  const left = (change: (tx: typeof db) => Promise<unknown>) => status(db.transaction().execute(async (tx) => { await lockCouncil(tx, o.organizationId); await change(tx); await assertChairLeft(tx, o.organizationId); }));
  const end = (who: Who, on: string) => (tx: typeof db) => tx.updateTable('council_office').set({ ends_on: on }).where('mandate_id', '=', o.mandates[who]).execute();

  it('may go while the other office has a working account, on every day to come', async () => {
    expect(await left(end('chair', o.today))).toBe(200);
    expect(await left(end('deputy', addDays(o.today, 30)))).toBe(409);
  });

  it('may not go while the deputy is locked or has never signed in', async () => {
    await db.updateTable('app_user').set({ password_hash: null }).where('id', '=', o.users.deputy).execute();
    expect(await left(end('chair', addDays(o.today, 3)))).toBe(409);
  });
});

describe('settings of the council', () => {
  it('stay closed areas until the questions are answered, once', async () => {
    await reset(db);
    const res = await app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Neu', name: 'Otto Muster', email: 'neu@example.org', password: 'korrekt-pferd-batterie' } });
    const chair = client(app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
    expect((await chair.get('/meetings')).body.type).toMatch(/council-not-set-up$/);
    expect((await chair.get('/council/me')).body).toMatchObject({ setUp: false, office: 'chair' });
    expect((await chair.get('/council/settings')).body).toMatchObject({ settings: null, setUp: false, hostingNotes: { employer: expect.any(String) } });
    expect((await chair.post('/council/setup', { ...COUNCIL, localHolidays: ['augsburg'] })).body.type).toMatch(/holiday-not-in-land$/);
    expect((await chair.post('/council/setup', { ...COUNCIL, term: { ...COUNCIL.term, seats: 8 } })).status).toBe(400);
    expect((await chair.post('/council/setup', { ...COUNCIL, term: { ...COUNCIL.term, startsOn: '2029-01-01' } })).body.type).toMatch(/term-starts-later$/);
    expect((await chair.post('/council/setup', { ...COUNCIL, office: 'deputy' })).body).toMatchObject({ setUp: true, settings: { land: 'NW', factorForCases: false, agents: null } });
    expect((await chair.get('/council/me')).body).toMatchObject({ setUp: true, office: 'deputy', mandate: { startsOn: '2026-05-01' } });
    expect((await chair.post('/council/setup', COUNCIL)).body.type).toMatch(/already-set-up$/);
  });

  it('fix who runs the server where the operator knows it', async () => {
    const chair = o.as('chair');
    expect((await chair.get('/council/settings')).body.hostingFixed).toBeNull();
    config.hostingShape = 'host';
    try {
      expect((await chair.patch('/council/settings', { hostingShape: 'employer' })).body.type).toMatch(/hosting-fixed$/);
      expect((await chair.patch('/council/settings', { hostingShape: 'host' })).body).toMatchObject({ hostingFixed: 'host', settings: { hostingShape: 'host' } });
      await reset(db);
      const res = await app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Neu', name: 'Otto Muster', email: 'neu@example.org', password: 'korrekt-pferd-batterie' } });
      const fresh = client(app, { cookie: `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}` });
      expect((await fresh.post('/council/setup', COUNCIL)).body.type).toMatch(/hosting-fixed$/);
      expect((await fresh.post('/council/setup', { ...COUNCIL, hostingShape: 'host' })).status).toBe(201);
    } finally { config.hostingShape = ''; }
  });

  it('answer with the open cases whose last day is another one in the new state', async () => {
    // Received on Thursday 20 May 2027: Corpus Christi on the 27th is a holiday in North Rhine-Westphalia, not in Berlin.
    await o.addCase(3, '2027-05-20');
    const chair = o.as('chair');
    expect((await chair.patch('/council/settings', { establishment: 'Werk Süd' })).body.movedCases).toBeUndefined();
    const moved = await chair.patch('/council/settings', { land: 'BE' });
    expect(moved.body, JSON.stringify(moved.body)).toMatchObject({ settings: { land: 'BE', establishment: 'Werk Süd' } });
    expect(moved.body.movedCases).toBeGreaterThanOrEqual(1);
    const stale = await app.inject({ method: 'PATCH', url: '/api/v1/council/settings', headers: { cookie: o.cookies.chair, 'if-match': '"alt"' }, payload: { land: 'NW' } });
    expect(stale.statusCode).toBe(412);
    expect((await o.as('member').patch('/council/settings', { land: 'NW' })).status).toBe(403);
  });

  it('switch the factor and the agents only for somebody with an own second factor', async () => {
    const on = { enabled: true, resolutionOn: o.today, understood: true };
    expect((await o.as('deputy').put('/council/factor', { required: true })).body.type).toMatch(/own-factor-first$/);
    expect((await o.as('deputy').put('/council/agents', on)).body.type).toMatch(/own-factor-first$/);
    expect((await o.as('chair').put('/council/agents', { ...on, understood: false })).status).toBe(400);
    expect((await o.as('chair').put('/council/agents', { ...on, resolutionOn: addDays(o.today, 1) })).body.type).toMatch(/resolution-in-future$/);
    expect((await o.as('chair').put('/council/agents', on)).body.settings.agents).toMatchObject({ resolutionOn: o.today });
    expect((await o.as('chair').put('/council/factor', { required: true })).body.settings.factorForCases).toBe(true);
    expect((await o.as('member').get('/cases')).body.type).toMatch(/totp-required$/);
    expect((await o.as('chair').put('/council/agents', { enabled: false })).body.settings.agents).toBeNull();
    const log = await db.selectFrom('audit_event').select('action').where('entity_type', '=', 'council_settings').orderBy('id').execute();
    expect((await o.as('chair').get('/audit-events?action=council_settings')).body.items).toHaveLength(4);
    expect(log.map((e) => e.action)).toEqual(['council_settings.set_up', 'council_settings.agents_on', 'council_settings.factor_on', 'council_settings.agents_off']);
  });
});
