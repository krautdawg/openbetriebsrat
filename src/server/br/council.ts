import { type Selectable, sql } from 'kysely';
import type { AppUser, Db, OrganizationTable } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { orgToday } from '../tenant.ts';
import { splitName } from './people.ts';

interface Account { email: string; name: string; passwordHash: string | null }

/**
 * An organisation with its first account (setup, seed:accounts, the operator). Rights follow from mandates, so the account
 * comes with a person, a provisional term of three seats, a mandate and the office of the chair. POST /council/setup puts
 * the real term in place; until then the areas of the council's work stay closed (br/gate.ts).
 */
export async function createCouncil(tx: Db, v: { name: string; isDemo: boolean; hostname: string | null; admin: Account }): Promise<{ org: Selectable<OrganizationTable>; user: AppUser }> {
  const org = await tx.insertInto('organization').values({ name: v.name, is_demo: v.isDemo, hostname: v.hostname }).returningAll().executeTakeFirstOrThrow();
  await sql`select ov_seed_builtin_roles(${org.id}::uuid)`.execute(tx);
  const today = await orgToday(tx, org.id);
  const { id: termId } = await tx.insertInto('council_term').values({ organization_id: org.id, seats: 3, election: 'persons', starts_on: today, regular_end_on: `${Number(today.slice(0, 4)) + 4}-05-31`, active: true }).returning('id').executeTakeFirstOrThrow();
  const { user, mandateId } = await addMember(tx, org.id, v.admin, termId);
  await tx.insertInto('council_office').values({ organization_id: org.id, mandate_id: mandateId, office: 'chair', starts_on: today }).execute();
  return { org, user };
}

/** An account with a person and a seat in a term from today on, by default the active one. */
export async function addMember(tx: Db, organizationId: string, a: Account, termId?: string) {
  const term = termId ?? (await activeTerm(tx, organizationId)).id;
  const user = await tx.insertInto('app_user').values({ organization_id: organizationId, email: a.email, name: a.name, password_hash: a.passwordHash }).returningAll().executeTakeFirstOrThrow();
  // Always a new person: somebody of the same name may already have an account of their own.
  const { firstName, lastName } = splitName(a.name);
  const person = await tx.insertInto('person').values({ organization_id: organizationId, kind: 'natural', first_name: firstName, last_name: lastName }).returning('id').executeTakeFirstOrThrow();
  await tx.insertInto('person_account').values({ organization_id: organizationId, person_id: person.id, user_id: user.id }).execute();
  const m = await tx.insertInto('mandate').values({ organization_id: organizationId, term_id: term, person_id: person.id, kind: 'member', starts_on: await orgToday(tx, organizationId) }).returning('id').executeTakeFirstOrThrow();
  return { user, personId: person.id, mandateId: m.id };
}

/** The term that is running today; it goes on after its regular end until the next one is activated. */
export async function activeTerm(db: Db, organizationId: string) {
  const t = await db.selectFrom('council_term').selectAll().where('organization_id', '=', organizationId).where('active', '=', true)
    .where(sql<boolean>`br_today(organization_id) <@ daterange(starts_on, ended_on, '[]')`).executeTakeFirst();
  if (!t) throw notFound('Amtszeit');
  return t;
}

/** Serialises changes to offices, mandates and accounts per council, so that two at once cannot remove the last chair. */
export const lockCouncil = (tx: Db, organizationId: string) => tx.selectFrom('organization').select('id').where('id', '=', organizationId).forUpdate().execute();

/**
 * Call it after the change, inside the transaction and under lockCouncil: on every day from today on somebody with a working
 * account is chair or deputy. An account that is locked or never accepted its invitation does not count.
 */
export async function assertChairLeft(tx: Db, organizationId: string) {
  const { rows: [r] } = await sql<{ ok: boolean }>`
    select coalesce(range_agg(daterange(o.starts_on, o.ends_on, '[]') * daterange(m.starts_on, m.ends_on, '[]') * daterange(t.starts_on, t.ended_on, '[]')), '{}'::datemultirange)
      @> daterange(br_today(${organizationId}::uuid), null) as ok
    from council_office o
      join mandate m on m.id = o.mandate_id and m.kind = 'member'
      join council_term t on t.id = m.term_id and t.active
      join person_account a on a.person_id = m.person_id
      join app_user u on u.id = a.user_id and u.status = 'active' and u.password_hash is not null
    where o.organization_id = ${organizationId}`.execute(tx);
  if (!r?.ok) throw new Problem(409, 'last-admin', 'Dann hätte an einem Tag niemand mit Zugang Vorsitz oder Stellvertretung.', 'Besetze zuerst das andere Amt mit jemandem, der sich anmelden kann.');
}
