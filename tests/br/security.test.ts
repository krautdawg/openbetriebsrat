import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readCsv } from '../../src/server/br/import/text.ts';
import { sha256 } from '../../src/server/auth/session.ts';
import { reset, testApp } from '../helpers.ts';
import { exampleCouncil, type ExampleCouncil, type Who } from './fixtures.ts';

/** The findings of the outside security test of 30 December 2026. */
const ctx = await testApp();
const { db } = ctx;
let o: ExampleCouncil;
beforeAll(async () => { await reset(db); o = await exampleCouncil(ctx); });
afterAll(() => ctx.close());

const send = async (who: Who, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) => {
  const r = await ctx.app.inject({ method, url: `/api/v1${url}`, headers: { cookie: o.cookies[who], 'if-match': '*', ...(method === 'POST' && { 'idempotency-key': randomUUID() }) }, ...(method !== 'GET' && { payload: payload ?? {} }) });
  return { status: r.statusCode, type: r.statusCode >= 400 ? String(r.json().type).split('/').at(-1) : null };
};

describe('a member and the request about themselves', () => {
  const own = { status: 403, type: 'own-case' };
  it('may read it, and changes neither the request nor its votes', async () => {
    await db.updateTable('council_case').set({ person_id: o.people.member }).where('id', '=', o.otherCase).execute();
    expect((await send('member', 'GET', `/cases/${o.otherCase}`)).status).toBe(200);
    expect(await send('member', 'PATCH', `/cases/${o.otherCase}`, { department: 'Büro' })).toEqual(own);
    expect(await send('member', 'POST', `/cases/${o.otherCase}/close`, { as: 'withdrawn', reason: 'erledigt' })).toEqual(own);
    expect(await send('member', 'POST', `/cases/${o.otherCase}/replies`, { kind: 'consent' })).toEqual(own);
    expect(await send('member', 'POST', `/agenda-items/${o.items.other}/resolutions`, { wording: 'Zustimmung', yes: 3, no: 0, abstained: 0 })).toEqual(own);
    expect((await send('chair', 'PATCH', `/cases/${o.otherCase}`, { department: 'Büro' })).status).toBe(200);
    expect((await send('member', 'PATCH', `/cases/${o.caseId}`, { department: 'Büro' })).status).toBe(200);
  });

  it('may do it when nobody else has an account for it: the period runs on', async () => {
    const others = Object.entries(o.users).filter(([w]) => w !== 'member').map(([, id]) => id);
    await db.updateTable('app_user').set({ status: 'disabled' }).where('id', 'in', others).execute();
    try {
      expect((await send('member', 'PATCH', `/cases/${o.otherCase}`, { department: 'Versand' })).status).toBe(200);
    } finally {
      await db.updateTable('app_user').set({ status: 'active' }).where('id', 'in', others).execute();
    }
  });
});

it('nobody without the right to cases takes a personnel case off the agenda', async () => {
  await db.insertInto('minutes').values({ organization_id: o.organizationId, meeting_id: o.meetingId }).execute();
  expect(await send('office', 'PUT', `/agenda-items/${o.items.hiring}/result`, { dropped: true })).toMatchObject({ status: 403 });
});

it('the register of persons and lists of old resolutions need the second factor that the cases need', async () => {
  await db.updateTable('council_settings').set({ factor_for_cases: true }).execute();
  try {
    const closed = { status: 403, type: 'totp-required' };
    expect(await send('member', 'GET', '/persons')).toEqual(closed);
    expect(await send('member', 'GET', `/persons/${o.employeeId}/privacy`)).toEqual(closed);
    const { id } = await db.insertInto('import_run').values({ organization_id: o.organizationId, layout: 'resolutions', file_name: 'x.csv', rows_encrypted: 'x' }).returning('id').executeTakeFirstOrThrow();
    expect(await send('deputy', 'GET', `/imports/${id}`)).toEqual(closed);
  } finally {
    await db.updateTable('council_settings').set({ factor_for_cases: false }).execute();
  }
});

it('an invitation link does not open an account that has a second factor', async () => {
  const token = 'einladung-aus-einer-alten-mail-000000000000';
  await db.updateTable('app_user').set({ password_hash: null, invite_token_hash: sha256(token), invite_expires_at: new Date(Date.now() + 86_400_000), totp_enabled_at: new Date() }).where('id', '=', o.users.absent).execute();
  const accept = () => ctx.app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token, password: 'ein-anderes-langes-passwort' } });
  expect((await accept()).statusCode).toBe(400);
  await db.updateTable('app_user').set({ totp_enabled_at: null }).where('id', '=', o.users.absent).execute();
  expect((await accept()).statusCode).toBe(200);
});

it('a broken Origin is refused, not an error of the server', async () => {
  const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: { cookie: o.cookies.guest, origin: 'null' }, payload: {} });
  expect([r.statusCode, r.json().type.split('/').at(-1)]).toEqual([403, 'cross-origin']);
});

it('a list of millions of lines is refused while it is read, empty lines do not count', () => {
  expect(() => readCsv('A\n'.repeat(5_000_000))).toThrow('Die Tabelle ist zu groß.');
  expect(readCsv(`Name\n${';;\n'.repeat(5000)}A`)).toEqual([{ line: 1, cells: ['Name'] }, { line: 5002, cells: ['A'] }]);
});
