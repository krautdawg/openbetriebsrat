import { sql } from 'kysely';
import { type PassedOver, standInFor, type StandInProposal } from '../../shared/br/standIn.ts';
import type { Db } from '../db.ts';
import { notFound } from '../http/problem.ts';

/**
 * Who takes the place of a member (design section 3.3), or "by hand" with the facts. With `meetingId` absences, declines and
 * people who already stand in there are left out, with `itemId` those affected by the item too; without both it answers
 * who moves up for good. Called for an invitation (l3) and at the end of a mandate (l2).
 */
export async function proposeStandIn(db: Db, organizationId: string, q: { mandateId: string; day: string; meetingId?: string; itemId?: string }): Promise<StandInProposal> {
  const nobody: StandInProposal = { candidate: null, byHand: null, passedOver: [] };
  const member = await db.selectFrom('mandate').select(['kind', 'term_id']).where('id', '=', q.mandateId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!member) throw notFound('Mandat');
  if (member.kind !== 'member') return nobody;
  const term = await db.selectFrom('council_term').select(['election', 'minority_gender', 'minority_min']).where('id', '=', member.term_id).executeTakeFirstOrThrow();
  const rows = await db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id')
    .select(['m.id as mandateId', 'm.kind', 'm.list_label as listLabel', 'm.list_place as listPlace', 'm.votes', 'm.gender', sql<string>`concat_ws(' ', p.first_name, p.last_name)`.as('name'),
      sql<boolean>`exists (select 1 from absence a where a.mandate_id = m.id and ${q.day}::date between a.starts_on and a.ends_on)`.as('away')])
    .where('m.term_id', '=', member.term_id).where('m.kind', 'in', ['member', 'substitute'])
    // The member's own mandate may just have ended.
    .where((eb) => eb.or([eb('m.id', '=', q.mandateId), sql<boolean>`${q.day}::date <@ daterange(m.starts_on, m.ends_on, '[]')`])).orderBy('m.id').execute();
  const others = rows.filter((r) => r.mandateId !== q.mandateId);

  const invited = q.meetingId ? await db.selectFrom('participant').select(['mandate_id', 'role', 'only_item_id', 'reply', 'reply_reason']).where('organization_id', '=', organizationId).where('meeting_id', '=', q.meetingId).where('mandate_id', 'is not', null).execute() : [];
  const seat = (id: string) => invited.find((p) => p.role === 'member' && p.mandate_id === id);
  // Could come but does not: no substitute (step 1).
  if (seat(q.mandateId)?.reply_reason === 'not_prevented') return nobody;
  const affected = new Set(q.itemId ? (await sql<{ id: string }>`
    select p.mandate_id as id from item_absence a join participant p on p.id = a.participant_id where a.item_id = ${q.itemId} and a.reason = 'affected' and p.mandate_id is not null
    union select m.id from agenda_item i join council_case c on c.id = i.case_id join mandate m on m.id = c.affected_mandate_id or (m.person_id = c.person_id and m.term_id = ${member.term_id})
      where i.id = ${q.itemId} and i.organization_id = ${organizationId}`.execute(db)).rows.map((r) => r.id) : []);

  const standsIn = (id: string) => invited.some((p) => p.role === 'stand_in' && p.mandate_id === id && p.reply !== 'no' && (!p.only_item_id || !q.itemId || p.only_item_id === q.itemId));
  const passed = (r: (typeof rows)[number]): PassedOver | undefined => {
    if (!q.meetingId) return undefined;
    if (affected.has(r.mandateId)) return 'affected';
    if (invited.some((p) => p.role === 'stand_in' && p.mandate_id === r.mandateId && p.reply === 'no')) return 'declined';
    if (standsIn(r.mandateId)) return 'stands_in_already';
    return r.away ? 'absent' : undefined;
  };
  /** Whether a member keeps the seat on paper: who is prevented and has no stand-in yet does not count for the minority. */
  const stays = (id: string, away: boolean) => {
    const p = seat(id);
    return !affected.has(id) && (p?.reply === 'no' ? p.reply_reason === 'not_prevented' : p?.reply === 'yes' || !away);
  };
  return standInFor({
    election: term.election, minorityGender: term.minority_gender, minorityMin: term.minority_min, member: rows.find((r) => r.mandateId === q.mandateId)!,
    substitutes: others.filter((r) => r.kind === 'substitute').map((r) => ({ ...r, why: passed(r) })),
    others: others.filter((r) => (r.kind === 'member' ? !q.meetingId || stays(r.mandateId, r.away) : standsIn(r.mandateId) && !affected.has(r.mandateId))),
  });
}
