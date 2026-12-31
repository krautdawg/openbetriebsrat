import { type Selectable, sql } from 'kysely';
import type { CaseAgendaAnswer } from '../../shared/br/cases.ts';
import { KINDS_102, KINDS_99, type MeetingKind, numberText, type ReplyReason } from '../../shared/br/common.ts';
import { answeredOn, periodsOf } from '../../shared/br/deadline.ts';
import type { AgendaItem, MeetingDetail, MeetingRow, Participant } from '../../shared/br/meetings.ts';
import type { UiLang } from '../../shared/lang.ts';
import { audit } from '../audit.ts';
import { config } from '../config.ts';
import type { Db } from '../db.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { msg } from '../lang/index.ts';
import { sendSystemMail } from '../mail/system.ts';
import { type Actor, can } from '../policy.ts';
import { appUrlFor, orgToday } from '../tenant.ts';
import { councilPlace, factsOf, repliesOf } from './access.ts';
import { activeTerm } from './council.ts';
import { isAgent } from './gate.ts';
import { refusal } from './refusals.ts';
import type { AgendaItemTable, MeetingTable } from './tables.ts';

export type Meeting = Selectable<MeetingTable> & { opened: boolean; signed: boolean };
export type Item = Selectable<AgendaItemTable>;

/** "22.03.2027" or "22 Mar 2027". */
export const dayText = (lang: UiLang, day: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'de-DE', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
export const isDraft = (x: { via_agent: boolean; adopted_at: Date | null }) => x.via_agent && !x.adopted_at;
/** Stand-ins and guests: they see only what they are invited to (br/gate.ts lets them in through `own`). */
export const invitedOnly = (actor: Actor) => !can(actor, 'meetings', 'read');

export const meetingsOf = (db: Db, organizationId: string) => db.selectFrom('meeting').leftJoin('minutes', 'minutes.meeting_id', 'meeting.id').selectAll('meeting')
  .select([sql<boolean>`minutes.meeting_id is not null`.as('opened'), sql<boolean>`minutes.signed_on is not null`.as('signed')]).where('meeting.organization_id', '=', organizationId);

const stateOf = (m: Meeting): MeetingRow['state'] => (m.cancelled_at ? 'cancelled' : isDraft(m) ? 'draft' : m.signed ? 'signed' : m.opened ? 'open' : m.invited_at ? 'invited' : 'planned');
export const rowDto = (m: Meeting): MeetingRow => ({ id: m.id, kind: m.kind, heldOn: m.held_on, startsAt: m.starts_at.slice(0, 5), place: m.place, remoteAllowed: m.remote_allowed, state: stateOf(m), viaAgent: m.via_agent });
export const itemDto = (i: Item): AgendaItem => ({ id: i.id, position: i.position, title: i.title, goal: i.goal, majority: i.majority, javVotes: i.jav_votes, announced: !!i.announced_at, dropped: !!i.dropped_at, draft: isDraft(i), hasCase: !!i.case_id, version: versionOf(i.updated_at) });

/** The seats a person holds by an invitation that still counts: until the end of the day, a stand-in only while not declined. */
export const invitedSeats = (db: Db, actor: Actor) => db.selectFrom('participant as p').innerJoin('mandate as m', 'm.id', 'p.mandate_id').innerJoin('person_account as a', 'a.person_id', 'm.person_id').innerJoin('meeting as g', 'g.id', 'p.meeting_id')
  .where('p.organization_id', '=', actor.organizationId).where('a.user_id', '=', actor.userId).where('p.invited_at', 'is not', null).where('g.held_on', '>=', sql<string>`br_today(g.organization_id)`)
  .where((eb) => eb.or([eb('p.role', '<>', 'stand_in'), eb('p.reply', 'is distinct from', 'no')]));

/** A meeting the actor may see, and for stand-ins the items they are there for (null = all). */
export async function openMeeting(db: Db, actor: Actor, id: string): Promise<{ m: Meeting; onlyItems: string[] | null }> {
  const m = await meetingsOf(db, actor.organizationId).where('meeting.id', '=', id).executeTakeFirst();
  if (!m) throw notFound('Sitzung');
  if (!invitedOnly(actor)) return { m, onlyItems: null };
  const seats = await invitedSeats(db, actor).select('p.only_item_id').where('p.meeting_id', '=', id).execute();
  if (!seats.length) throw notFound('Sitzung');
  return { m, onlyItems: seats.some((s) => !s.only_item_id) ? null : seats.map((s) => s.only_item_id!) };
}

/** The meeting, held still for a change; a cancelled one takes none. */
export async function lockMeeting(tx: Db, organizationId: string, id: string): Promise<Meeting> {
  if (!(await tx.selectFrom('meeting').select('id').where('id', '=', id).where('organization_id', '=', organizationId).forUpdate().executeTakeFirst())) throw notFound('Sitzung');
  const m = await meetingsOf(tx, organizationId).where('meeting.id', '=', id).executeTakeFirstOrThrow();
  if (m.cancelled_at) throw refusal('meeting_over');
  return m;
}
export async function assertAhead(db: Db, m: Meeting) {
  if (m.held_on < (await orgToday(db, m.organization_id))) throw new Problem(409, 'meeting-past', 'Der Tag dieser Sitzung ist vorbei.');
}

export const itemsOf = (db: Db, meetingId: string): Promise<Item[]> => db.selectFrom('agenda_item').selectAll().where('meeting_id', '=', meetingId).orderBy('position').execute();

/**
 * Everybody at a meeting with name and address. Where several councils share one mail server, only who has accepted the
 * account has an address: nobody gets a stranger's words by mail there, the chair hands out the printed invitation. An absence that somebody entered counts as a decline until they answer.
 */
export async function peopleOf(db: Db, meetingId: string) {
  const email = config.multiTenant ? sql<string | null>`case when u.invite_token_hash is null then u.email end` : sql<string | null>`coalesce(u.email, n.email)`;
  const rows = await db.selectFrom('participant as p').innerJoin('meeting as g', 'g.id', 'p.meeting_id').leftJoin('mandate as m', 'm.id', 'p.mandate_id').leftJoin('person as n', 'n.id', 'm.person_id')
    .leftJoin('person_account as a', 'a.person_id', 'm.person_id').leftJoin('app_user as u', (j) => j.onRef('u.id', '=', 'a.user_id').on('u.status', '=', 'active'))
    .leftJoin('absence as x', (j) => j.onRef('x.mandate_id', '=', 'p.mandate_id').on(sql<boolean>`g.held_on between x.starts_on and x.ends_on`))
    .selectAll('p').select(['n.id as person_id', 'a.user_id', 'u.ui_language', email.as('email'), sql<string>`coalesce(p.guest_name, concat_ws(' ', n.first_name, n.last_name))`.as('name'), 'x.reason as absent', sql<boolean>`exists (select from agenda_item i where i.id = p.only_item_id and i.case_id is not null)`.as('for_case'), sql<boolean>`m.id is null or g.held_on <@ daterange(m.starts_on, m.ends_on, '[]')`.as('in_office')])
    .where('p.meeting_id', '=', meetingId).orderBy(sql`array_position(array['member', 'stand_in', 'guest'], p.role)`).orderBy('name').orderBy('p.id').execute();
  return rows.map((p) => ({ ...p, lang: (p.ui_language ?? 'de') as UiLang, answer: p.reply ?? (p.absent ? ('no' as const) : null), why: (p.reply_reason ?? (p.reply ? null : p.absent)) as ReplyReason | null }));
}
export type Person = Awaited<ReturnType<typeof peopleOf>>[number];
/** Somebody has to come in their place; "could come but does not" needs no substitute. */
export const prevented = (p: Person) => p.answer === 'no' && p.why !== 'not_prevented';
/** The stand-in of a member that still counts, for the whole meeting or one item. */
export const standInOf = (people: Person[], memberId: string, itemId?: string) => people.find((p) => p.role === 'stand_in' && p.stands_for === memberId && p.answer !== 'no' && (!p.only_item_id || p.only_item_id === itemId));

export const personDto = (actor: Actor) => (p: Person): Participant => {
  const own = !!p.user_id && p.user_id === actor.userId, closed = invitedOnly(actor) && !own;
  // A stand-in for the item of a case gives away whom the case is about.
  const hidden = p.for_case && !own && !can(actor, 'cases', 'read');
  return {
    id: p.id, role: p.role, mandateId: p.mandate_id, name: p.name, guestKind: p.guest_kind, standsFor: hidden ? null : p.stands_for, onlyItemId: p.only_item_id, rule: p.rule, ruleNote: closed || hidden ? null : p.rule_note,
    invitation: !p.invited_at ? 'none' : p.opened_at ? 'opened' : p.mail_failed ? 'failed' : p.channel === 'by_hand' ? 'by_hand' : 'sent',
    reply: p.answer, replyReason: closed ? null : p.why, repliedAt: p.replied_at?.toISOString() ?? null, own,
  };
};

/** The page of a meeting, narrowed: agents get dates and titles, stand-ins their items, both no drafts of others. */
export async function meetingDetail(db: Db, actor: Actor, id: string): Promise<MeetingDetail> {
  const { m, onlyItems } = await openMeeting(db, actor, id);
  const agent = isAgent(actor);
  if (!agent && actor.userId) {
    await sql`update participant p set opened_at = now() from mandate d, person_account a where p.meeting_id = ${id} and p.invited_at is not null and p.opened_at is null
      and d.id = p.mandate_id and a.person_id = d.person_id and a.user_id = ${actor.userId}`.execute(db);
  }
  const items = (await itemsOf(db, id)).filter((i) => (!onlyItems || onlyItems.includes(i.id)) && (!invitedOnly(actor) || !isDraft(i)));
  return {
    ...rowDto(m), remoteUntil: m.remote_until, remoteObjections: m.remote_objections, employerToldOn: m.employer_told_on, invitedAt: m.invited_at?.toISOString() ?? null, cancelReason: agent ? null : m.cancel_reason,
    items: items.map(itemDto), ...(!agent && { participants: (await peopleOf(db, id)).map(personDto(actor)) }), version: versionOf(m.updated_at),
  };
}

/** Puts everybody of these kinds with a mandate on the day on the list; who has none any more and is not invited yet leaves it. */
async function seat(tx: Db, meetingId: string, kinds: string[]) {
  await sql`delete from participant p using meeting g where g.id = p.meeting_id and g.id = ${meetingId} and p.invited_at is null and exists (
    select from mandate m join participant q on q.mandate_id = m.id where q.id in (p.id, p.stands_for) and not g.held_on <@ daterange(m.starts_on, m.ends_on, '[]'))`.execute(tx);
  await sql`insert into participant (organization_id, meeting_id, mandate_id, role, guest_kind)
    select g.organization_id, g.id, m.id, case when m.kind = 'member' then 'member' else 'guest' end, case when m.kind <> 'member' then m.kind end
    from meeting g join mandate m on m.term_id = g.term_id and g.held_on <@ daterange(m.starts_on, m.ends_on, '[]')
    where g.id = ${meetingId} and m.kind = any(${kinds}) and not exists (select from participant p where p.meeting_id = g.id and p.mandate_id = m.id and p.only_item_id is null)`.execute(tx);
}
/** Members always; who stands for SBV and JAV is a choice after the first list, so only a new meeting takes them by itself. */
export const seatMembers = (tx: Db, meetingId: string) => seat(tx, meetingId, ['member']);

export async function createMeeting(tx: Db, actor: Actor, v: { heldOn: string; startsAt: string; place: string; kind?: MeetingKind; remoteUntil?: string | null }) {
  const term = await activeTerm(tx, actor.organizationId);
  const { id } = await tx.insertInto('meeting').values({
    organization_id: actor.organizationId, term_id: term.id, kind: v.kind ?? 'regular', held_on: v.heldOn, starts_at: v.startsAt, place: v.place,
    remote_allowed: !!v.remoteUntil, remote_until: v.remoteUntil ?? null, via_agent: isAgent(actor), created_by: actor.userId,
  }).returning('id').executeTakeFirstOrThrow();
  await seat(tx, id, ['member', 'sbv', 'jav']);
  await audit(tx, actor.organizationId, actor, { action: 'meeting.created', entityType: 'meeting', entityId: id, diff: { heldOn: [null, v.heldOn], startsAt: [null, v.startsAt], place: [null, v.place] } });
  return id;
}

/** Once a session is open: whom a case is about does not deliberate or vote on it, unless the council decides otherwise (br_affected). */
export const markAffected = (tx: Db, meetingId: string, itemId: string | null = null) => sql`insert into item_absence (item_id, participant_id, meeting_id, organization_id, reason)
  select b.item_id, b.participant_id, b.meeting_id, n.organization_id, 'affected' from br_affected b join minutes n on n.meeting_id = b.meeting_id
  where b.meeting_id = ${meetingId} and (${itemId}::uuid is null or b.item_id = ${itemId}::uuid) on conflict do nothing`.execute(tx);

type NewItem = Pick<Item, 'title' | 'goal'> & Partial<Pick<Item, 'majority' | 'jav_votes' | 'proposal_encrypted' | 'case_id' | 'via_agent' | 'adopted_at'>>;
/** At the end of the agenda; the caller holds the meeting. The title stays out of the log: somebody may have typed a name. */
export async function addItem(tx: Db, actor: Actor, meetingId: string, v: NewItem): Promise<Item> {
  const { n } = await tx.selectFrom('agenda_item').select(sql<number>`coalesce(max(position), 0) + 1`.as('n')).where('meeting_id', '=', meetingId).executeTakeFirstOrThrow();
  const i = await tx.insertInto('agenda_item').values({ via_agent: isAgent(actor), ...v, organization_id: actor.organizationId, meeting_id: meetingId, position: n }).returningAll().executeTakeFirstOrThrow();
  await markAffected(tx, meetingId, i.id);
  // Who has left is not there for a new item either, and must not count among those present.
  await sql`insert into item_absence (item_id, participant_id, meeting_id, organization_id, reason)
    select ${i.id}, p.id, p.meeting_id, p.organization_id, 'left' from participant p where p.meeting_id = ${meetingId} and (p.gone
      or exists (select from item_absence a join agenda_item last on last.id = a.item_id where a.participant_id = p.id and a.reason = 'left' and last.meeting_id = ${meetingId} and last.position = ${n - 1}))
    on conflict do nothing`.execute(tx);
  await audit(tx, actor.organizationId, actor, { action: 'agenda_item.created', entityType: 'agenda_item', entityId: i.id, diff: { goal: [null, i.goal] } });
  return i;
}

/** The last useful meeting day of each case that still waits for an answer: null while the receipt is unknown, absent when nothing is open. */
export async function targetsOf(db: Db, organizationId: string, caseIds: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (!caseIds.length) return out;
  const [place, cases, replies] = await Promise.all([
    councilPlace(db, organizationId),
    db.selectFrom('council_case').selectAll().where('organization_id', '=', organizationId).where('id', 'in', caseIds).where('closed_on', 'is', null).execute(),
    db.selectFrom('case_reply').select(['case_id', 'kind', 'covers', 'delivered_on', 'delivered_at', 'voided_at', 'addressed_to']).where('organization_id', '=', organizationId).where('case_id', 'in', caseIds).execute(),
  ]);
  for (const c of cases) {
    const own = replies.filter((r) => r.case_id === c.id), open = periodsOf(factsOf(c, own), place).filter((p) => !answeredOn(p, repliesOf(own)));
    if (open.length) out.set(c.id, open.some((p) => !p.targetOn) ? null : open.map((p) => p.targetOn!).sort()[0]!);
  }
  return out;
}

/** Which meeting a case goes to: an existing one or a new extraordinary one. */
export type MeetingRef = { meetingId: string } | { meeting: { heldOn: string; startsAt: string; place: string } };

/**
 * Puts a case on an agenda under a neutral title ("Personelle Maßnahme 2027/001, § 99"), inside the caller's transaction.
 * Called by POST /cases/:id/agenda (l1). After an invitation the item waits for the supplement.
 */
export async function addCaseToMeeting(tx: Db, actor: Actor, caseId: string, ref: MeetingRef): Promise<CaseAgendaAnswer> {
  const c = await tx.selectFrom('council_case').select(['id', 'kind', 'case_year', 'case_no', 'closed_on']).where('id', '=', caseId).where('organization_id', '=', actor.organizationId).forShare().executeTakeFirst();
  if (!c) throw notFound('Anfrage');
  if (c.closed_on) throw refusal('case_closed');
  const meetingId = 'meetingId' in ref ? ref.meetingId : await createMeeting(tx, actor, { ...ref.meeting, kind: 'extra' });
  const m = await lockMeeting(tx, actor.organizationId, meetingId);
  if ('meetingId' in ref) await assertAhead(tx, m);
  if ((await itemsOf(tx, meetingId)).some((i) => i.case_id === caseId && !i.dropped_at)) throw new Problem(409, 'case-on-agenda', 'Dieser Vorgang steht schon auf der Tagesordnung.');
  const number = numberText(c.case_year, c.case_no), is = (kinds: readonly string[]) => kinds.includes(c.kind);
  const title = c.kind === 'other' ? `Anfrage des Arbeitgebers ${number}` : `Personelle Maßnahme ${number}, § ${is(KINDS_99) ? 99 : is(KINDS_102) ? 102 : 103}`;
  const item = await addItem(tx, actor, meetingId, { title, goal: 'resolution', case_id: caseId });
  const target = (await targetsOf(tx, actor.organizationId, [caseId])).get(caseId);
  return { itemId: item.id, meetingId, afterTarget: !!target && m.held_on > target };
}

/** Who gets which mail. `items`: the titles it names. */
export interface Letter { to: Pick<Person, 'id' | 'name' | 'email' | 'lang'> & { role?: Person['role'] }; key: 'meeting_invitation' | 'meeting_cancelled' | 'meeting_reply_no'; items?: Item[]; first?: boolean }
/** Sends after the commit and answers with the participants a mail went out to. Neutral titles only: no name of an employee, no reason. */
export async function sendLetters(db: Db, m: Meeting, letters: Letter[]) {
  const link = `${await appUrlFor(db, m.organization_id)}/sitzungen/${m.id}`;
  const factor = (await db.selectFrom('council_settings').select('factor_for_cases').where('organization_id', '=', m.organization_id).executeTakeFirst())?.factor_for_cases;
  const ok = await Promise.all(letters.map(({ to, key, items = [], first }) => sendSystemMail(db, m.organization_id, key, to.email!, {
    name: to.name, tag: dayText(to.lang, m.held_on), uhrzeit: m.starts_at.slice(0, 5), ort: m.place, punkte: items.map((i) => `${i.position}. ${i.title}`).join('\n') + (factor && to.role === 'stand_in' && items.some((i) => i.case_id) ? `\n\n${msg(to.lang, 'mail.meeting_invitation.factor')}` : ''),
    anlass: msg(to.lang, first ? 'mail.meeting_invitation.first' : 'mail.meeting_invitation.supplement'), link,
  }, [], to.lang)));
  return letters.filter((_, n) => ok[n]).map((l) => l.to.id);
}

/**
 * Marks people as invited: by mail or, without an address or on request, on paper. `mail_failed` stands until the relay has
 * taken the mail (deliver), so a crash in between shows as a failure and the next call sends again.
 */
export async function markInvited(tx: Db, people: Person[], byHand: readonly string[] = []) {
  const paper = (p: Person) => !p.email || byHand.includes(p.id) || p.channel === 'by_hand';
  for (const channel of ['email', 'by_hand'] as const) {
    const ids = people.filter((p) => paper(p) === (channel === 'by_hand')).map((p) => p.id);
    if (ids.length) await tx.updateTable('participant').set({ invited_at: sql<Date>`coalesce(invited_at, now())`, channel, mail_failed: channel === 'email' }).where('id', 'in', ids).execute();
  }
  return people.filter((p) => !paper(p));
}
export async function deliver(db: Db, m: Meeting, letters: Letter[]) {
  const sent = await sendLetters(db, m, letters);
  if (sent.length) await db.updateTable('participant').set({ mail_failed: false }).where('id', 'in', sent).execute();
  return { sent: sent.length, failed: letters.length - sent.length };
}
