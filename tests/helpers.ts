import { randomUUID } from 'node:crypto';
import { codeAt, currentStep } from '../src/server/auth/totp.ts';
import { MIGRATIONS_TABLE } from '../src/server/migrate.ts';
import { sql } from 'kysely';
import { buildApp } from '../src/server/app.ts';
import { addMember } from '../src/server/br/council.ts';
import { createDb, type Db } from '../src/server/db.ts';
import type { Module } from '../src/server/policy.ts';
import { orgToday } from '../src/server/tenant.ts';

const url = process.env.TEST_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openbetriebsrat_test';

export async function testApp() {
  const db = createDb(url);
  await reset(db);
  const app = await buildApp(db, { serveWeb: false, authRateLimit: 10_000 });
  await app.ready();
  return { app, db, close: async () => { await app.close(); await db.destroy(); } };
}

/**
 * Empties every table except the migration log. The audit log refuses TRUNCATE, so tests switch
 * triggers off for this one transaction (needs a superuser, which only the test database has).
 */
export async function reset(db: Db) {
  const { rows } = await sql<{ tablename: string }>`select tablename from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  if (!rows.length) return;
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(', ')} restart identity cascade`).execute(tx);
  });
}

type App = Awaited<ReturnType<typeof testApp>>['app'];

/** Runs the first-run setup and returns the session cookie header for later requests. */
export async function setupOrganization(app: App, overrides: Partial<{ organizationName: string; email: string; password: string }> = {}) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/setup',
    payload: { organizationName: 'Musterorganisation Lindenhof', name: 'Erika Mustermann', email: 'erika@example.org', password: 'korrekt-pferd-batterie', ...overrides },
  });
  if (res.statusCode !== 201) throw new Error(`setup failed: ${res.body}`);
  const cookie = `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
  // With a second factor, as recommended; enrolling also confirms the session for ten minutes.
  const totp = await enrollTotp(app, cookie, overrides.password ?? 'korrekt-pferd-batterie');
  await setupCouncil(app, cookie);
  return { cookie, me: res.json(), totp };
}

/** The council's own set-up: until then its areas stay closed. */
export const COUNCIL = {
  employerName: 'Beispielwerk GmbH', establishment: 'Werk Nord', land: 'NW', overTwenty: true, hostingShape: 'council', office: 'chair',
  term: { seats: 9, election: 'persons', minorityGender: null, minorityMin: null, startsOn: '2026-05-01', regularEndOn: '2030-05-31' },
} as const;
export async function setupCouncil(app: App, cookie: string, values: object = {}) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/council/setup', headers: { cookie, 'idempotency-key': randomUUID() }, payload: { ...COUNCIL, ...values } });
  if (res.statusCode !== 201) throw new Error(`council setup failed: ${res.body}`);
}

/** Sets up TOTP for the signed-in user; returns the secret and the recovery codes. */
export async function enrollTotp(app: App, cookie: string, password = 'ein-sehr-langes-passwort') {
  const setup = await app.inject({ method: 'POST', url: '/api/v1/auth/totp/setup', headers: { cookie }, payload: { password } });
  if (setup.statusCode !== 200) throw new Error(`totp setup failed: ${setup.body}`);
  const secret = setup.json().secret as string;
  const enable = await app.inject({ method: 'POST', url: '/api/v1/auth/totp/enable', headers: { cookie }, payload: { code: codeAt(secret, currentStep()) } });
  if (enable.statusCode !== 200) throw new Error(`totp enable failed: ${enable.body}`);
  return { secret, recoveryCodes: enable.json().recoveryCodes as string[] };
}

/** The TOTP code for the next time step (codes may not repeat within a step). */
export const totpNow = (secret: string, offset = 0) => codeAt(secret, currentStep() + offset);

/** JSON request helper bound to a cookie or bearer token. */
export function client(app: App, auth: { cookie?: string; token?: string }) {
  const headers = { ...(auth.cookie ? { cookie: auth.cookie } : {}), ...(auth.token ? { authorization: `Bearer ${auth.token}` } : {}) };
  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown) => {
    // A fresh idempotency key per call, as the web client does.
    // PATCH needs If-Match; tests that are not about concurrency overwrite on purpose (`*`).
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: method === 'POST' ? { ...headers, 'idempotency-key': randomUUID() } : method === 'PATCH' ? { 'if-match': '*', ...headers } : headers, ...(method === 'GET' ? {} : { payload: (payload ?? {}) as object }) });
    return { status: res.statusCode, body: res.body ? (res.headers['content-type']?.includes('json') ? res.json() : res.body) : null, headers: res.headers };
  };
  return {
    get: (url: string) => call('GET', url),
    post: (url: string, body?: unknown) => call('POST', url, body),
    patch: (url: string, body?: unknown) => call('PATCH', url, body),
    put: (url: string, body?: unknown) => call('PUT', url, body),
    del: (url: string) => call('DELETE', url),
  };
}

type Permissions = Partial<Record<Module, 'read' | 'write'>>;
/** Two roles the chassis tests need to prove limited rights; the product has none that reads persons without the note. */
const EXTRA: Record<string, [Permissions, string[]]> = {
  Mitarbeit: [{ persons: 'write', communication: 'write', documents: 'write' }, []],
  Lesezugriff: [{ persons: 'read', documents: 'read' }, ['note', 'birth_date']],
};

/** Nobody can define a role here, so a test bends a built-in one: the name, rights and hidden fields of one not used yet. */
export async function customRole(app: App, name: string, permissions: Permissions, restrictedFields: string[] = []) {
  await app.db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    const { numUpdatedRows: n } = await tx.updateTable('role').set({ name, permissions, restricted_fields: restrictedFields })
      .where('id', '=', (eb) => eb.selectFrom('role').select('id').where('name', 'in', ['Büro', 'Büro mit Personalfällen', 'Mitglied']).orderBy('name').limit(1)).executeTakeFirst();
    if (!n) throw new Error('no built-in role left to bend');
  });
}

/** An account that is still invited, with the mandate or office its role follows from. */
export async function accountWithRole(app: App, name: string, email: string, roleName: string) {
  const { db } = app;
  const roleOf = () => db.selectFrom('role').select(['builtin_key', 'organization_id']).where('name', '=', roleName).orderBy('organization_id').executeTakeFirst();
  if (!(await roleOf()) && EXTRA[roleName]) await customRole(app, roleName, ...EXTRA[roleName]);
  const role = await roleOf();
  if (!role) throw new Error(`no role ${roleName}`);
  const key = role.builtin_key;
  return db.transaction().execute(async (tx) => {
    const { user, mandateId } = await addMember(tx, role.organization_id, { email, name, passwordHash: null });
    const today = await orgToday(tx, role.organization_id);
    if (key === 'admin') await tx.insertInto('council_office').values({ organization_id: role.organization_id, mandate_id: mandateId, office: 'deputy', starts_on: today }).execute();
    else if (key === 'guest') await tx.updateTable('mandate').set({ kind: 'sbv' }).where('id', '=', mandateId).execute();
    else if (key !== 'member') await tx.updateTable('mandate').set({ kind: 'office', allowed_on: today, cases_allowed_on: key === 'office_cases' ? today : null }).where('id', '=', mandateId).execute();
    return { id: user.id, mandateId };
  });
}

/** Accepts an invitation; returns the session cookie. */
export async function acceptInvite(app: App, inviteToken: string) {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/accept-invite', payload: { token: inviteToken, password: 'ein-sehr-langes-passwort' } });
  if (res.statusCode !== 200) throw new Error(res.body);
  return `ov_session=${res.cookies.find((c) => c.name === 'ov_session')!.value}`;
}

/** Creates an account whose mandate or office gives it the role, accepts the invite and returns a cookie: no second factor, confirmed with the password. */
export async function userWithRole(app: App, adminCookie: string, roleName: string, email = `${roleName.toLowerCase().replace(/\W/g, '')}@example.org`) {
  const { id } = await accountWithRole(app, `${roleName} Test`, email, roleName);
  const invited = await client(app, { cookie: adminCookie }).post(`/users/${id}/invite`, {});
  if (invited.status !== 200) throw new Error(JSON.stringify(invited.body));
  const cookie = await acceptInvite(app, invited.body.inviteToken);
  const confirmed = await app.inject({ method: 'POST', url: '/api/v1/auth/step-up/password', headers: { cookie }, payload: { password: 'ein-sehr-langes-passwort' } });
  if (confirmed.statusCode !== 200) throw new Error(confirmed.body);
  return cookie;
}
