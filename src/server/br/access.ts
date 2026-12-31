import { type Selectable, sql } from 'kysely';
import type { Land, LocalHoliday } from '../../shared/br/common.ts';
import type { Facts, Place, Reply } from '../../shared/br/deadline.ts';
import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { type Actor, can, factorMissing, requirePermission } from '../policy.ts';
import type { CaseReplyTable, CouncilCaseTable, CouncilSettingsTable } from './tables.ts';

export type CaseRecord = Selectable<CouncilCaseTable>;

/**
 * Opens a personnel case for somebody and writes down that they looked: the only way a route may hand out a case, a letter
 * or one of its files (§ 34 (3) BetrVG lets every member look, so the look is recorded instead of refused). Members and
 * office with cases:read get every case; a stand-in gets the cases of the items they stand in for, until the end of that day.
 */
export async function caseView(db: Db, actor: Actor, caseId: string, part: 'case' | 'file' | 'letter' = 'case'): Promise<CaseRecord> {
  const row = await db.selectFrom('council_case').selectAll().where('id', '=', caseId).where('organization_id', '=', actor.organizationId).executeTakeFirst();
  if (!can(actor, 'cases', 'read') && (factorMissing(actor, 'cases') || !row || !(await standsInFor(db, actor, caseId)))) {
    // The same answer whether the case exists or not.
    requirePermission(actor, 'cases', 'read');
  }
  if (!row) throw notFound('Anfrage');
  await audit(db, actor.organizationId, actor, { action: 'case.viewed', entityType: 'council_case', entityId: row.id, personId: row.person_id, diff: { part: [null, part] } });
  return row;
}

/**
 * Nobody works on the request about themselves: whoever is concerned stays out of the matter (§ 25 (1) sentence 2 BetrVG;
 * BAG 7 ABR 82/11). Looking stays allowed. If nobody else has an account that could do it, they may: a period that runs out
 * unanswered is worse, and the log names them.
 */
export async function assertNotOwnCase(tx: Db, actor: Actor, caseId: string) {
  if (!actor.userId) return;
  const { rows: [r] } = await sql<{ own: boolean }>`
    with concerned as (select a.user_id from council_case c left join mandate m on m.id = c.affected_mandate_id
      join person_account a on a.organization_id = c.organization_id and a.person_id in (c.person_id, m.person_id) where c.id = ${caseId})
    select exists (select 1 from concerned where user_id = ${actor.userId}) and exists (
      select 1 from role_grant g join role r on r.id = g.role_id join app_user u on u.id = g.user_id and u.status = 'active' and u.password_hash is not null
      where g.organization_id = ${actor.organizationId} and r.permissions->>'cases' = 'write' and g.user_id not in (select user_id from concerned)) as own`.execute(tx);
  if (r?.own) throw new Problem(403, 'own-case', 'In dieser Anfrage geht es um Dich.', 'Lesen kannst Du sie. Ändern und Abstimmungen eintragen muss jemand anderes aus dem Betriebsrat.');
}

/** Whether the actor is invited as a stand-in to a meeting (or only an item of it) that deals with this case, today or later. */
async function standsInFor(db: Db, actor: Actor, caseId: string) {
  if (!actor.userId || actor.via === 'token' || !actor.grants.some((g) => g.builtinKey === 'stand_in')) return false;
  const { rows: [r] } = await sql<{ ok: boolean }>`
    select exists (select 1 from participant p
      join mandate m on m.id = p.mandate_id join person_account a on a.person_id = m.person_id and a.user_id = ${actor.userId}
      join meeting g on g.id = p.meeting_id and g.cancelled_at is null and g.held_on >= br_today(g.organization_id)
      join agenda_item i on i.meeting_id = g.id and i.case_id = ${caseId} and (p.only_item_id is null or p.only_item_id = i.id)
      where p.role = 'stand_in' and p.invited_at is not null and p.reply is distinct from 'no' and p.organization_id = ${actor.organizationId}) as ok`.execute(db);
  return !!r?.ok;
}

/** A row as the deadline functions want it. `askedOn` is the first letter asking for papers that arrived. */
export const factsOf = (c: CaseRecord, replies: readonly Pick<Selectable<CaseReplyTable>, 'kind' | 'delivered_on' | 'voided_at'>[]): Facts => ({
  kind: c.kind, receivedOn: c.received_on, receivedAt: c.received_at?.slice(0, 5) ?? null, receivedBy: c.received_by, chairPrevented: c.chair_prevented, receiverEntitled: c.receiver_entitled, reachedChairOn: c.reached_chair_on,
  documents: c.documents, completedOn: c.completed_on, extendedTo: c.extended_to, extendedOn: c.extended_on, dueOn: c.due_on,
  askedOn: replies.filter((r) => r.kind === 'ask_documents' && r.delivered_on && !r.voided_at).map((r) => r.delivered_on!).sort()[0] ?? null,
});
/** Letters that can answer the employer. One to an authority (§ 17 (3) KSchG) is none of them: the employer's period keeps running. */
export const repliesOf = (rows: readonly Pick<Selectable<CaseReplyTable>, 'kind' | 'covers' | 'delivered_on' | 'delivered_at' | 'voided_at' | 'addressed_to'>[]): Reply[] =>
  rows.filter((r) => !r.voided_at && !r.addressed_to).map((r) => ({ kind: r.kind, covers: r.covers, deliveredOn: r.delivered_on, deliveredAt: r.delivered_at?.slice(0, 5) ?? null }));

export const placeOf = (s: Pick<Selectable<CouncilSettingsTable>, 'land' | 'local_holidays' | 'office_closes_at'>): Place =>
  ({ land: s.land as Land, local: s.local_holidays as LocalHoliday[], closesAt: s.office_closes_at.slice(0, 5) });

/** Where the council's deadlines are counted. */
export const councilPlace = async (db: Db, organizationId: string): Promise<Place> =>
  placeOf(await db.selectFrom('council_settings').select(['land', 'local_holidays', 'office_closes_at']).where('organization_id', '=', organizationId).executeTakeFirstOrThrow());
