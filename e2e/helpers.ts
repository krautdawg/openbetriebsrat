import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { type Browser, expect, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { createDb, type Db } from '../src/server/db.ts';
import { accountWithRole, COUNCIL } from '../tests/helpers.ts';

export const ADMIN = { email: 'erika@example.org', password: 'korrekt-pferd-batterie' };
export const PASSWORD = 'ein-sehr-langes-passwort';
// The first spec sets up TOTP for the admin and leaves the session here for the specs after it.
const STATE = 'test-results/.e2e-admin.json';
interface State { secret: string; cookies: { name: string; value: string; domain: string; path: string }[] }
const saved = () => (existsSync(STATE) ? (JSON.parse(readFileSync(STATE, 'utf8')) as State) : null);

export function saveAdmin(state: State) {
  writeFileSync(STATE, JSON.stringify(state));
}

/** Signs in as the chair: reuses the stored session, else logs in (with TOTP), else sets up council and second factor, so a spec also runs alone. */
export async function signIn(page: Page) {
  const setup = await page.request.get('/api/v1/setup');
  if ((await setup.json()).needsSetup) {
    await page.request.post('/api/v1/setup', { data: { organizationName: 'Betriebsrat Beispielwerk', name: 'Erika Mustermann', ...ADMIN } });
    const { secret } = await (await page.request.post('/api/v1/auth/totp/setup', { data: { password: ADMIN.password } })).json();
    await page.request.post('/api/v1/auth/totp/enable', { data: { code: codeAt(secret, currentStep()) } });
    const council = await page.request.post('/api/v1/council/setup', { data: COUNCIL });
    expect(council.ok(), await council.text()).toBe(true);
    saveAdmin({ secret, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
    return;
  }
  const state = saved();
  if (state) {
    await page.context().addCookies(state.cookies);
    if ((await page.request.get('/api/v1/auth/me')).ok()) return;
  }
  const r = await (await page.request.post('/api/v1/auth/login', { data: ADMIN })).json();
  if (!r.totpRequired || !state) return;
  await page.request.post('/api/v1/auth/login/totp', { data: { ticket: r.ticket, code: await freshCode(state.secret) } });
  saveAdmin({ ...state, cookies: (await page.context().cookies()).filter((c) => c.name === 'ov_session') });
}

/** A code counts once, and three wrong ones end the session (tests/auth). The specs need more than one in half a minute, so the last use is forgotten. */
async function freshCode(secret: string) {
  await withDb((db) => db.updateTable('app_user').set({ totp_last_step: null, failed_logins: 0 }).where('email', '=', ADMIN.email).execute());
  return codeAt(secret, currentStep());
}

/** Ends the mandates and offices that earlier specs left, all but the chair's: seven seats are soon taken. */
export const freeSeats = () => withDb((db) => db.transaction().execute(async (tx) => {
  await sql`set local session_replication_role = replica`.execute(tx);
  await sql`update council_office set ends_on = starts_on where ends_on is null and office <> 'chair'`.execute(tx);
  await sql`update mandate m set ends_on = m.starts_on where m.ends_on is null and not exists (select from council_office o where o.mandate_id = m.id and o.ends_on is null)`.execute(tx);
}));

/** Confirms the chair's session; late in a run the last confirmation is older than ten minutes. */
export async function stepUp(page: Page) {
  const r = await page.request.post('/api/v1/auth/step-up', { data: { code: await freshCode(saved()!.secret) } });
  expect(r.ok(), await r.text()).toBe(true);
}

/** Reads or writes test data straight in the e2e database, for example with tests/br/fixtures.ts. */
export async function withDb<T>(work: (db: Db, organizationId: string) => Promise<T>) {
  const db = createDb(process.env.E2E_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openbetriebsrat_e2e');
  try {
    return await work(db, (await db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id);
  } finally {
    await db.destroy();
  }
}

/** Somebody with the mandate or office that gives the role (tests/helpers.ts), without a second factor, signed in in a browser of their own. */
export async function signInAs(admin: Page, browser: Browser, roleName: string, email: string, name = 'Olga Ohne') {
  await signIn(admin);
  await stepUp(admin);
  const { id } = await withDb((db) => accountWithRole({ db } as never, name, email, roleName));
  const invited = await admin.request.post(`/api/v1/users/${id}/invite`, { data: {} });
  expect(invited.ok(), await invited.text()).toBe(true);
  const context = await browser.newContext({ locale: 'de-DE' });
  expect((await context.request.post('/api/v1/auth/accept-invite', { data: { token: (await invited.json()).inviteToken, password: PASSWORD } })).ok()).toBe(true);
  return context.newPage();
}
