import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_OPERATIONS } from '../src/server/policy.ts';
import { accountWithRole, client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let cookie: string;
let admin: ReturnType<typeof client>;
beforeEach(async () => {
  await reset(ctx.db);
  cookie = (await setupOrganization(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
});

describe('rights follow from the mandate', () => {
  it('lists six roles nobody can change, copy, delete or hand out', async () => {
    const roles = (await admin.get('/roles')).body as { id: string; name: string; builtin: boolean }[];
    expect(roles.map((r) => r.name)).toEqual(['Büro', 'Büro mit Personalfällen', 'Ersatz im Einsatz', 'Mitglied', 'SBV und JAV', 'Vorsitz']);
    expect(roles.every((r) => r.builtin)).toBe(true);
    const { id } = await accountWithRole(ctx.app, 'Kim Koch', 'kim@example.org', 'Mitglied');
    const refused = [
      () => admin.post('/roles', { name: 'Küche', permissions: {} }), () => admin.patch(`/roles/${roles[0]!.id}`, { name: 'Neu' }), () => admin.del(`/roles/${roles[0]!.id}`),
      () => admin.post('/users', { name: 'Eve', email: 'eve@example.org', grants: [{ roleId: roles[5]!.id }] }), () => admin.patch(`/users/${id}`, { grants: [{ roleId: roles[5]!.id }] }),
    ];
    for (const call of refused) expect((await call()).body).toMatchObject({ status: 409, type: expect.stringMatching(/rights-follow-mandate$/), title: 'Rechte folgen aus dem Mandat.' });
    expect(AGENT_OPERATIONS).toHaveLength(9);
  });

  it('says why an account has a right and until when', async () => {
    const { id, mandateId } = await accountWithRole(ctx.app, 'Kim Koch', 'kim@example.org', 'Vorsitz');
    await ctx.db.updateTable('mandate').set({ ends_on: '2099-12-31', end_reason: 'Rücktritt' }).where('id', '=', mandateId).execute();
    const r = (await admin.get(`/users/${id}/permissions`)).body;
    expect(r.reasons).toEqual([{ roleName: 'Mitglied', reason: 'mandate', until: '2099-12-31' }, { roleName: 'Vorsitz', reason: 'office', until: '2099-12-31' }]);
    expect(r.modules).toContainEqual({ module: 'cases', level: 'write' });
  });

  it('never locks out the last chair who can sign in', async () => {
    const other = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Vorsitz') });
    const chair = (await admin.get('/auth/me')).body.id;
    expect((await other.patch(`/users/${chair}`, { status: 'disabled' })).status).toBe(200);
    // Now the deputy is alone; only the deputy could lock that account, and nobody locks their own.
    expect((await other.patch(`/users/${(await other.get('/auth/me')).body.id}`, { status: 'disabled' })).body.type).toMatch(/self-disable$/);
    await ctx.db.updateTable('app_user').set({ status: 'active' }).where('id', '=', chair).execute();
    await ctx.db.updateTable('council_office').set({ ends_on: '2099-01-01' }).where('office', '=', 'deputy').execute();
    expect((await other.patch(`/users/${chair}`, { status: 'disabled' })).body.type).toMatch(/last-admin$/);
  });
});
