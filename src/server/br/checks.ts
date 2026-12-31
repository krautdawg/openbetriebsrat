import { sql } from 'kysely';
import type { CheckList } from '../../shared/br/meetings.ts';
import type { UiLang } from '../../shared/lang.ts';
import { addDays } from '../../shared/dates.ts';
import type { Db } from '../db.ts';
import { notFound } from '../http/problem.ts';
import { msg, type MsgKey } from '../lang/index.ts';
import { dayText, isDraft, itemsOf, meetingsOf, peopleOf, prevented, standInOf, targetsOf } from './meetings.ts';

type Gap = CheckList['gaps'][number];

/** The gaps of a meeting (design section 3.4), for the page of the meeting and the overview. */
export async function meetingChecks(db: Db, organizationId: string, meetingId: string, lang: UiLang): Promise<CheckList> {
  const m = await meetingsOf(db, organizationId).where('meeting.id', '=', meetingId)
    .select([sql<string>`br_today(meeting.organization_id)`.as('today'), sql<string | null>`(select (meeting.invited_at at time zone o.time_zone)::date from organization o where o.id = meeting.organization_id)`.as('invited_on'), sql<string>`(select o.time_zone from organization o where o.id = meeting.organization_id)`.as('time_zone')]).executeTakeFirst();
  if (!m) throw notFound('Sitzung');
  const [people, all, term, settings, mandates] = await Promise.all([
    peopleOf(db, meetingId), itemsOf(db, meetingId),
    db.selectFrom('council_term').selectAll().where('id', '=', m.term_id).executeTakeFirstOrThrow(),
    db.selectFrom('council_settings').select(['invite_days', 'video_clause_on']).where('organization_id', '=', organizationId).executeTakeFirstOrThrow(),
    db.selectFrom('mandate as d').innerJoin('person as n', 'n.id', 'd.person_id').select(['d.id', 'd.kind', 'd.person_id', sql<string>`concat_ws(' ', n.first_name, n.last_name)`.as('name')])
      .where('d.term_id', '=', m.term_id).where('d.kind', 'in', ['member', 'sbv', 'jav']).where(sql<boolean>`${m.held_on}::date <@ daterange(d.starts_on, d.ends_on, '[]')`).orderBy('name').execute(),
  ]);
  const zone = new Intl.DateTimeFormat('sv-SE', { timeZone: m.time_zone });
  const items = all.filter((i) => !i.dropped_at && !isDraft(i)).map((i) => ({ ...i, announced_on: i.announced_at && zone.format(i.announced_at) }));
  const caseIds = items.flatMap((i) => i.case_id ?? []);
  const [targets, affected] = await Promise.all([
    targetsOf(db, organizationId, caseIds),
    caseIds.length ? db.selectFrom('council_case').select(['id', 'affected_mandate_id', 'person_id']).where('id', 'in', caseIds).execute() : [],
  ]);
  const day = (d: string) => dayText(lang, d);
  const gaps: Gap[] = [];
  const gap = (key: Gap['key'], text: MsgKey, vars: Record<string, string | number> = {}, at: Pick<Gap, 'itemId' | 'participantId'> = {}) => void gaps.push({ key, ...at, text: msg(lang, text, vars) });

  // Before the invitation everybody on the list still gets it, so only afterwards somebody can have been left out.
  const reached = (p: (typeof people)[number]) => !m.invited_at || (!!p.invited_at && (!p.mail_failed || !!p.opened_at));
  for (const d of mandates.filter((x) => x.kind === 'member')) {
    const p = people.find((x) => x.mandate_id === d.id && x.role === 'member');
    if (m.invited_at && !p?.invited_at) gap('member_not_invited', 'br.meetings.gap.member', { name: d.name }, p && { participantId: p.id });
    else if (p && !reached(p)) gap('member_not_invited', 'br.meetings.gap.mailFailed', { name: d.name }, { participantId: p.id });
  }
  const members = people.filter((p) => p.role === 'member');
  for (const p of members) {
    const standIn = standInOf(people, p.id);
    if (prevented(p) && !standIn) gap('stand_in_missing', 'br.meetings.gap.standIn', { name: p.name }, { participantId: p.id });
    else if (prevented(p) && standIn && !reached(standIn)) gap('stand_in_missing', 'br.meetings.gap.mailFailed', { name: standIn.name }, { participantId: standIn.id });
  }
  for (const kind of ['sbv', 'jav'] as const) {
    if (mandates.some((d) => d.kind === kind) && !people.some((p) => p.guest_kind === kind && reached(p))) gap(`${kind}_not_invited`, `br.meetings.gap.${kind}`);
  }
  if (!m.employer_told_on) gap('employer_not_told', 'br.meetings.gap.employer');
  // The law names no number of days, only "in time": without a rule of the council's own, one day or less is a question to it.
  const days = settings.invite_days, sent = m.invited_on ?? m.today;
  const late = (from: string) => addDays(from, days ?? 0) > m.held_on, close = (from: string) => days === null && addDays(from, 1) >= m.held_on;
  if (days && late(sent)) gap('notice_too_short', 'br.meetings.gap.notice', { days });
  else if (close(sent)) gap('notice_unclear', 'br.meetings.gap.noticeUnclear', { from: day(sent), day: day(m.held_on) });
  for (const i of items) {
    const at = { itemId: i.id }, n = i.position;
    const added = m.invited_at && (!i.announced_at ? m.today : i.announced_at > m.invited_at ? i.announced_on : null);
    if (i.announced_late || (added && !i.announced_at && (late(added) || added >= m.held_on))) gap('item_late', 'br.meetings.gap.itemLate', { n }, at);
    else if (added && close(added)) gap('notice_unclear', 'br.meetings.gap.itemUnclear', { n, from: day(added) }, at);
    if (i.goal === 'resolution' && !i.proposal_encrypted) gap('proposal_missing', 'br.meetings.gap.proposal', { n }, at);
    if (i.case_id && targets.has(i.case_id)) {
      const target = targets.get(i.case_id)!;
      if (!target) gap('after_target', 'br.meetings.gap.targetUnclear', { n }, at);
      else if (m.held_on > target) gap('after_target', 'br.meetings.gap.target', { n, day: day(target) }, at);
    }
    // Nameless: who is affected by a personnel case is for those who may open it.
    const p = members.find((x) => affected.some((a) => a.id === i.case_id && (a.affected_mandate_id === x.mandate_id || (!!a.person_id && a.person_id === x.person_id))));
    if (p && !prevented(p) && !standInOf(people, p.id, i.id)) gap('affected_member', 'br.meetings.gap.affected', { n }, { ...at, participantId: p.id });
  }
  if (m.remote_allowed && (!settings.video_clause_on || settings.video_clause_on > m.held_on)) gap('video_without_clause', 'br.meetings.gap.video');
  const council = term.reduced_to ?? term.seats; // br_base, as for the quorum
  if (m.remote_allowed && 4 * m.remote_objections >= council) gap('too_many_objections', 'br.meetings.gap.objections', { n: m.remote_objections, seats: council });
  if (term.ended_on && m.held_on > term.ended_on) gap('term_over', 'br.meetings.gap.termEnded', { day: day(term.ended_on) });
  else for (const p of people.filter((x) => x.invited_at && !x.in_office && x.answer !== 'no')) gap('mandate_over', 'br.meetings.gap.mandate', { name: p.name }, { participantId: p.id });
  if (!term.ended_on && m.held_on > term.regular_end_on) gap('term_over', 'br.meetings.gap.term', { day: day(term.regular_end_on) });
  return { complete: !gaps.length, gaps };
}
