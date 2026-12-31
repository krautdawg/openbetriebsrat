import { sql } from 'kysely';
import { BRAND } from '../shared/brand.ts';
import { audit } from './audit.ts';
import { hashPassword, passwordProblem } from './auth/password.ts';
import type { Db } from './db.ts';
import { addMember, createCouncil } from './br/council.ts';

type Account = { email: string; password: string; name: string };

/** Creates an account with a seat in the running term, e.g. the second public demo account. */
export async function createMember(tx: Db, organizationId: string, a: Account) {
  const { user } = await addMember(tx, organizationId, { email: a.email, name: a.name, passwordHash: await hashPassword(a.password) });
  await audit(tx, organizationId, null, { action: 'user.created', entityType: 'app_user', entityId: user.id });
}

/**
 * Creates the first works council with its chair and a member, for test and staging installs. The chair is asked for employer and state on signing in.
 * Idempotent: an existing organisation or user is left as it is, passwords included. Never logs a password.
 */
export async function seedAccounts(db: Db, v: { organizationName: string; admin: Account; user?: Account }) {
  const done: string[] = [];
  for (const a of [v.admin, v.user]) {
    const problem = a && passwordProblem(a.password);
    if (problem) throw new Error(`Passwort für ${a.email}: ${problem}`);
  }
  await db.transaction().execute(async (tx) => {
    // The same lock as POST /setup, so the two never both create an organisation.
    await sql`select pg_advisory_xact_lock(4711)`.execute(tx);
    let org = await tx.selectFrom('organization').select('id').orderBy('created_at').executeTakeFirst();
    const exists = (email: string) => tx.selectFrom('app_user').select('id').where(sql<string>`lower(email)`, '=', email.toLowerCase()).executeTakeFirst();
    if (!org) {
      const { org: created, user } = await createCouncil(tx, { name: v.organizationName, isDemo: false, hostname: null, admin: { email: v.admin.email, name: v.admin.name, passwordHash: await hashPassword(v.admin.password) } });
      await audit(tx, created.id, null, { action: 'organization.setup', entityType: 'organization', entityId: created.id });
      await audit(tx, created.id, null, { action: 'user.created', entityType: 'app_user', entityId: user.id });
      org = created;
      done.push(`Betriebsrat und Vorsitz ${v.admin.email} angelegt`);
    } else if (!(await exists(v.admin.email))) {
      throw new Error(`Es gibt schon eine Organisation, aber keinen Zugang ${v.admin.email}. Lege ihn in der Verwaltung an.`);
    } else done.push(`Vorsitz ${v.admin.email} gibt es schon (unverändert)`);

    if (v.user) {
      if (await exists(v.user.email)) done.push(`Zugang ${v.user.email} gibt es schon (unverändert)`);
      else {
        await createMember(tx, org.id, v.user);
        done.push(`Zugang ${v.user.email} (Mitglied) angelegt`);
      }
    }
  });
  return done;
}

/** Reads ADMIN_EMAIL/ADMIN_PASSWORD (required) and TEST_EMAIL/TEST_PASSWORD (optional, both or neither). */
export function accountsFromEnv(env: NodeJS.ProcessEnv) {
  const pair = (prefix: string) => {
    const email = env[`${prefix}_EMAIL`]?.trim();
    const password = env[`${prefix}_PASSWORD`];
    if (!email && !password) return undefined;
    if (!email || !password) throw new Error(`${prefix}_EMAIL und ${prefix}_PASSWORD gehören zusammen.`);
    return { email, password };
  };
  const admin = pair('ADMIN');
  if (!admin) throw new Error('ADMIN_EMAIL und ADMIN_PASSWORD fehlen.');
  const user = pair('TEST');
  return {
    organizationName: env.ORGANIZATION_NAME?.trim() || BRAND.name,
    admin: { ...admin, name: 'Vorsitz' },
    user: user && { ...user, name: 'Test-Zugang' },
  };
}
