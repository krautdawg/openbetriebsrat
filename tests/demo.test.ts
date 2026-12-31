import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { DEMO_LOGIN, DEMO_STAFF_LOGIN, DEMO_STAND_IN_LOGIN } from '../src/server/demo/login.ts';
import { seedDemo, wipe } from '../src/server/demo/seed.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { migrate } from '../src/server/migrate.ts';
import { testDbUrl } from './global-setup.ts';
import { client, reset, setupOrganization, testApp } from './helpers.ts';

const ctx = await testApp();
const mails: unknown[] = [];
setMailer({ sendMail: async (m: unknown) => { mails.push(m); return {}; } } as never);
afterAll(() => { setMailer(null); return ctx.close(); });
beforeEach(() => reset(ctx.db));

describe('demo mode', () => {
  it('loads the demo council, refuses a second load without reset, and never touches real data', async () => {
    await seedDemo(ctx.db);
    expect((await ctx.db.selectFrom('organization').select('is_demo').executeTakeFirstOrThrow()).is_demo).toBe(true);
    await expect(seedDemo(ctx.db)).rejects.toThrow(/schon geladen/);
    await seedDemo(ctx.db, { reset: true });
    expect(await ctx.db.selectFrom('council_case').select('id').execute()).toHaveLength(10);
    // The three public accounts sign in after a reset; the substitute sees the meeting of tomorrow and nothing else.
    const cookies: string[] = [];
    for (const [login, role] of [[DEMO_LOGIN, ['Mitglied', 'Vorsitz']], [DEMO_STAFF_LOGIN, ['Mitglied']], [DEMO_STAND_IN_LOGIN, ['Ersatz im Einsatz']]] as const) {
      const me = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: login });
      expect(me.statusCode, me.body).toBe(200);
      expect(me.json().roles.sort()).toEqual(role);
      cookies.push(`ov_session=${me.cookies.find((c) => c.name === 'ov_session')!.value}`);
    }
    const standIn = client(ctx.app, { cookie: cookies[2]! });
    expect((await standIn.get('/cases')).status).toBe(403);
    expect((await standIn.get('/meetings')).body.items).toHaveLength(1);
    // One signed session, one open, one ahead with a gap to look at.
    const chair = client(ctx.app, { cookie: cookies[0]! });
    const meetings = (await chair.get('/meetings')).body.items as { id: string; state: string }[];
    expect(meetings.map((m) => m.state).sort()).toEqual(['invited', 'open', 'signed']);
    expect((await chair.get(`/meetings/${meetings.find((m) => m.state === 'invited')!.id}/checks`)).body.gaps.map((g: { key: string }) => g.key)).toContain('affected_member');

    expect(mails).toEqual([]);

    await reset(ctx.db);
    await setupOrganization(ctx.app);
    await expect(seedDemo(ctx.db, { reset: true })).rejects.toThrow(/echte Daten/);
  }, 120_000);

  it('shows something to clear up, something for today and something answered on any day', async () => {
    const { rows: [original] } = await sql<{ def: string }>`select pg_get_functiondef('br_today(uuid)'::regprocedure) as def`.execute(ctx.db);
    try {
      // Easter Sunday, the Tuesday after, a Sunday after Christmas, New Year's Day, an ordinary Wednesday.
      for (const today of ['2027-03-28', '2027-03-30', '2026-12-27', '2027-01-01', '2027-02-17']) {
        await sql.raw(`create or replace function br_today(org uuid) returns date language sql stable as $$ select date '${today}' $$`).execute(ctx.db);
        await wipe(ctx.db);
        await seedDemo(ctx.db);
        const { cookies } = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: DEMO_LOGIN });
        const chair = client(ctx.app, { cookie: `ov_session=${cookies.find((c) => c.name === 'ov_session')!.value}` });
        const rows = (await chair.get('/cases')).body.items as { group: string }[];
        for (const [group, least] of [['clear_up', 2], ['today', 2], ['done', 1]] as const) expect(rows.filter((r) => r.group === group).length, `${today} ${group}`).toBeGreaterThanOrEqual(least);
      }
    } finally {
      await sql.raw(original!.def).execute(ctx.db);
    }
  }, 240_000);

  it('locks account and upload routes in the public demo', async () => {
    const cookie = (await setupOrganization(ctx.app)).cookie;
    const admin = client(ctx.app, { cookie });
    config.demoMode = true;
    try {
      expect((await admin.post('/api-tokens', { name: 'x', roleId: '01a00000-0000-7000-8000-000000000000' })).status).toBe(403);
      expect((await admin.post('/users', { name: 'X', email: 'x@example.org', grants: [] })).status).toBe(403);
      // The demo password is public: nobody may change it for everyone else.
      expect((await admin.post('/auth/password', { currentPassword: 'x', newPassword: 'ein-ganz-neues-passwort' })).status).toBe(403);
      expect((await admin.get('/users')).status).toBe(200);
      // Nor sign the others out, nor lock the shared account with wrong passwords.
      expect((await admin.post('/auth/sessions/revoke-others')).status).toBe(403);
      const login = (password: string) => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'erika@example.org', password } });
      for (let i = 0; i < 12; i++) expect((await login('falsch-falsch-falsch')).statusCode).toBe(401);
      expect((await login('korrekt-pferd-batterie')).statusCode).toBe(200);
      // Every byte upload is locked, whatever its route (Codex review of #11).
      const raw = (url: string, type = 'application/octet-stream') => ctx.app.inject({ method: 'POST', url: `/api/v1${url}`, headers: { cookie, 'content-type': type, 'x-file-name': 'a.pdf' }, payload: 'x' });
      expect((await raw('/files')).statusCode).toBe(403);
      // A route DEMO_LOCKED does not name, and the media type in another spelling.
      for (const type of ['application/octet-stream', 'Application/Octet-Stream', 'APPLICATION/OCTET-STREAM; x=1', ' application/octet-stream']) expect((await raw('/persons/01a00000-0000-7000-8000-000000000000/files', type)).json().type, type).toMatch(/\/demo$/);
      // Percent-encoded paths route to the same handler and must hit the same lock.
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/%75sers', headers: { cookie }, payload: { name: 'X', email: 'x@example.org', grants: [] } })).statusCode).toBe(403);
      // Nobody but the demo seed may run setup on a demo instance.
      await reset(ctx.db);
      expect((await ctx.app.inject({ method: 'POST', url: '/api/v1/setup', payload: { organizationName: 'Fremd', name: 'X Y', email: 'x@example.org', password: 'ein-langes-passwort' } })).statusCode).toBe(403);
    } finally {
      config.demoMode = false;
    }
  });

  it('tells the web app about the demo (all accounts, reset interval) only in demo mode', async () => {
    const off = (await ctx.app.inject({ url: '/api/v1/config' })).json();
    expect(off).toMatchObject({ demo: false, demoLogins: null, demoResetHours: null, language: 'de', languages: ['de', 'en'] });
    config.demoMode = true;
    try {
      const on = (await ctx.app.inject({ url: '/api/v1/config' })).json();
      expect(on.demo).toBe(true);
      expect(on.demoLogins.map((l: { role: string }) => l.role)).toEqual(['Vorsitz', 'Mitglied', 'Ersatzmitglied']);
      expect(on.demoResetHours).toBe(config.demoResetHours);
    } finally {
      config.demoMode = false;
    }
  });

  it('keeps the migration ledger when wiping', async () => {
    await wipe(ctx.db);
    await expect(migrate(testDbUrl, () => {})).resolves.not.toThrow();
  });

  it('validates the reset interval and keeps the last reset across restarts', async () => {
    const { demoResetHours } = await import('../src/server/config.ts');
    expect(demoResetHours(undefined)).toBe(24);
    expect(demoResetHours('0')).toBe(0);
    expect(() => demoResetHours('24h')).toThrow(/ganze Zahl/);
    expect(() => demoResetHours('1000')).toThrow();
    const { markDemoReset, resetDemoIfDue } = await import('../src/server/demo/reset.ts');
    await markDemoReset(ctx.db);
    expect(await resetDemoIfDue(ctx.db, 24)).toBe(false);
    expect(await resetDemoIfDue(ctx.db, 0)).toBe(false);
  });
});
