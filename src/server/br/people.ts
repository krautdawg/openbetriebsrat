import { sql } from 'kysely';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';

export type PersonRef = { id: string } | { lastName: string; firstName?: string | null };

/**
 * The person behind a mandate or a case, as an id. A name finds somebody only when first and last name match exactly one
 * living record; otherwise a new record is made, because joining two people would show one the data of the other.
 */
export async function findOrCreatePerson(tx: Db, organizationId: string, ref: PersonRef): Promise<{ id: string; created: boolean }> {
  if ('id' in ref) {
    const p = await tx.selectFrom('person').select(['id', 'status', 'kind']).where('id', '=', ref.id).where('organization_id', '=', organizationId).executeTakeFirst();
    if (!p) throw notFound('Person');
    if (p.status !== 'active' || p.kind !== 'natural') throw new Problem(409, 'person-archived', 'Diese Person ist archiviert.', 'Hol sie zuerst zurück oder leg sie neu an.');
    return { id: p.id, created: false };
  }
  const first = ref.firstName?.trim() || null, last = ref.lastName.trim();
  if (first) {
    const same = await tx.selectFrom('person').select('id').where('organization_id', '=', organizationId).where('status', '=', 'active').where('kind', '=', 'natural')
      .where(sql<string>`lower(first_name)`, '=', sql<string>`lower(${first})`).where(sql<string>`lower(last_name)`, '=', sql<string>`lower(${last})`).limit(2).execute();
    if (same.length === 1) return { id: same[0]!.id, created: false };
  }
  const p = await tx.insertInto('person').values({ organization_id: organizationId, kind: 'natural', first_name: first, last_name: last }).returning('id').executeTakeFirstOrThrow();
  return { id: p.id, created: true };
}

/** "Erika Maria Muster" → first and last name; a single word is the last name. */
export function splitName(name: string) {
  const words = name.trim().split(/\s+/), last = words.pop()!;
  return { firstName: words.join(' ') || null, lastName: last };
}
