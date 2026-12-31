import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { accountWithRole, client, reset, setupOrganization, testApp, userWithRole } from './helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
beforeEach(() => reset(ctx.db));

describe('GET /overview/counts', () => {
  it('counts waiting work, set-up gaps and only this council', async () => {
    const { cookie } = await setupOrganization(ctx.app);
    const admin = client(ctx.app, { cookie });
    expect((await admin.get('/overview/counts')).body).toEqual({ cases: 0, myTasks: 0, openTasks: 0, setup: { mfa: true, orgDetails: false, council: true, members: false, deputy: false } });

    await admin.patch('/organization', { street: 'Lindenweg 1', postalCode: '14542', city: 'Werder', email: 'info@example.org' });
    await admin.post('/tasks', { title: 'Schlüssel abholen', assigneeUserId: (await admin.get('/auth/me')).body.id });
    await admin.post('/tasks', { title: 'Offen für alle' });
    // An invited deputy cannot sign in yet, but the setup step is done.
    await accountWithRole(ctx.app, 'Kim Koch', 'kim@example.org', 'Vorsitz');
    const { id } = await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow();
    // A closed case and another council's case must not count here.
    const other = await sql<{ id: string }>`insert into organization (name) values ('Anderer Betriebsrat') returning id`.execute(ctx.db);
    for (const [org, no, closed] of [[id, 1, null], [id, 2, '2026-06-01'], [other.rows[0]!.id, 1, null]] as const) {
      await sql`insert into council_case (organization_id, case_year, case_no, kind, received_on, received_by, documents, closed_on, closed_as, calculation) values (${org}, 2026, ${no}, 'hiring', '2026-05-20', 'chair', 'complete', ${closed}, ${closed && 'answered'}, ${closed && '[]'}::jsonb)`.execute(ctx.db);
    }
    expect((await admin.get('/overview/counts')).body).toMatchObject({ cases: 1, myTasks: 1, openTasks: 2, setup: { mfa: true, orgDetails: true, council: true, members: true, deputy: true } });
  });

  it('gives an account without personnel cases or the council\'s settings null for those counts', async () => {
    const { cookie } = await setupOrganization(ctx.app);
    const office = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Büro', 'buero@example.org') });
    const r = await office.get('/overview/counts');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ cases: null, myTasks: 0, setup: { mfa: false, council: null, members: null, deputy: null } });
  });
});
