import { createHash } from 'node:crypto';
import { type Selectable, sql } from 'kysely';
import { type Attachment, type AttachmentKind, numberText } from '../../shared/br/common.ts';
import { wordOf } from '../../shared/br/deadline.ts';
import type { Resolution, Seat, SeatRole, Session, SessionItem } from '../../shared/br/session.ts';
import { addDays, minDate } from '../../shared/dates.ts';
import { decrypt } from '../crypto.ts';
import type { Db, FileTable } from '../db.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import { type Actor, can } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { councilPlace, factsOf, repliesOf } from './access.ts';
import { endsWithinRest, livePeriods } from './cases.ts';
import { refusal } from './refusals.ts';
import type { AttachmentTable, MeetingTable, MinutesTable } from './tables.ts';

const text = (v: string | null) => (v ? decrypt(v) : null);
const hhmm = (v: string | null) => v?.slice(0, 5) ?? null;
type CaseRef = NonNullable<SessionItem['case']>;

/** Whether the actor may read what an item says about a case. The office without cases and members without the second factor may not. */
export const mayRead = (actor: Actor, item: { case_id: string | null }) => !item.case_id || can(actor, 'cases', 'read');
export const casesClosed = () => new Problem(403, 'cases-closed', 'Hier geht es um einen Personalfall.', 'Wortlaut und Niederschrift dazu sieht nur, wer Personalfälle sehen darf.');

/** Number, kind and periods of cases: today's state, and what silence meant on `day`. No name, so this is no look into the case. */
async function casesOf(db: Db, organizationId: string, ids: string[], today: string, day: string): Promise<Map<string, CaseRef>> {
  if (!ids.length) return new Map();
  const cases = await db.selectFrom('council_case').selectAll().where('organization_id', '=', organizationId).where('id', 'in', ids).execute();
  const replies = await db.selectFrom('case_reply').select(['case_id', 'kind', 'covers', 'delivered_on', 'delivered_at', 'voided_at', 'addressed_to']).where('case_id', 'in', ids).execute();
  const place = await councilPlace(db, organizationId);
  return new Map(cases.map((c) => {
    const mine = replies.filter((r) => r.case_id === c.id), periods = livePeriods(factsOf(c, mine), place, today, repliesOf(mine));
    return [c.id, {
      id: c.id, number: numberText(c.case_year, c.case_no), kind: c.kind,
      periods, silent: periods.map((p) => wordOf(p, c.kind, day)).filter((w) => w !== null),
    }];
  }));
}

/** Resolutions of the app by id, in the order asked for, with everything their texts need. */
export async function resolutionsOf(db: Db, organizationId: string, ids: string[]): Promise<(Resolution & { case_id: string | null })[]> {
  if (!ids.length) return [];
  const rows = await db.selectFrom('resolution as r').innerJoin('meeting as m', 'm.id', 'r.meeting_id').innerJoin('agenda_item as i', 'i.id', 'r.item_id').leftJoin('resolution as x', 'x.confirms_id', 'r.id')
    .selectAll('r').select(['m.held_on', 'i.title', 'i.case_id', 'x.id as replaced_by']).where('r.organization_id', '=', organizationId).where('r.id', 'in', ids).execute();
  const today = await orgToday(db, organizationId);
  const cases = await casesOf(db, organizationId, [...new Set(rows.filter((r) => r.suspended_on && r.case_id).map((r) => r.case_id!))], today, today);
  return rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)).map((r) => {
    const periods = cases.get(r.case_id ?? '')?.periods ?? [], first = (days: (string | null)[]) => days.filter((d) => d !== null).reduce((a: string | null, d) => (a ? minDate(a, d) : d), null);
    return {
      id: r.id, number: numberText(r.resolution_year, r.resolution_no), itemId: r.item_id, meetingId: r.meeting_id, heldOn: r.held_on, topic: r.title, wording: decrypt(r.wording_encrypted),
      yes: r.votes_yes, no: r.votes_no, abstained: r.votes_abstained, jav: r.jav_present ? { present: r.jav_present, yes: r.jav_yes, no: r.jav_no, abstained: r.jav_abstained } : null,
      present: r.present, base: r.base, majority: r.majority, adopted: r.adopted, votesText: null, resultText: null, imported: false,
      suspension: r.suspended_on ? {
        by: r.suspended_by!, on: r.suspended_on, restsUntil: addDays(r.held_on, 7),
        caseEndsOn: periods.some((p) => !p.endsOn) ? null : first(periods.map((p) => p.endsOn)), caseActBy: first(periods.map((p) => p.actBy)),
      } : null,
      confirmsId: r.confirms_id, bodyAgreed: r.rest_agreed, replacedById: r.replaced_by, version: versionOf(r.updated_at), case_id: r.case_id,
    };
  });
}
/** What the actor may see of it: about a case without the right to cases no wording. */
export const resolutionFor = (actor: Actor, { case_id, ...r }: Awaited<ReturnType<typeof resolutionsOf>>[number]): Resolution => (mayRead(actor, { case_id }) ? r : { ...r, wording: null });

export const attachmentDto = (a: Pick<Selectable<AttachmentTable>, 'kind' | 'employer_secret' | 'for_guests' | 'created_at'> & Pick<Selectable<FileTable>, 'id' | 'name' | 'mime_type' | 'size_bytes'>): Attachment =>
  ({ id: a.id, kind: a.kind, fileName: a.name, mimeType: a.mime_type, sizeBytes: Number(a.size_bytes), employerSecret: a.employer_secret, forGuests: a.for_guests, createdAt: a.created_at.toISOString() });

/** The whole meeting, before anything is held back. Only for sessionOf and the paper. */
async function load(db: Db, organizationId: string, userId: string | null, meetingId: string): Promise<Session> {
  const g = await db.selectFrom('meeting as m').innerJoin('council_term as t', 't.id', 'm.term_id').selectAll('m').select(['t.seats', sql<number>`br_base(t.id)`.as('base')]).where('m.id', '=', meetingId).where('m.organization_id', '=', organizationId).executeTakeFirst();
  if (!g) throw notFound('Sitzung');
  const today = await orgToday(db, organizationId);
  const m = await db.selectFrom('minutes').selectAll().where('meeting_id', '=', meetingId).executeTakeFirst();
  const items = await db.selectFrom('agenda_item').selectAll().select(sql<string | null>`case when announced_at > ${g.invited_at} then (announced_at at time zone (select time_zone from organization where id = ${organizationId}))::date end`.as('added_on')).where('meeting_id', '=', meetingId).where((eb) => eb.or([eb('via_agent', '=', false), eb('adopted_at', 'is not', null)])).orderBy('position').execute();
  const onTheDay = (from: string, to: string) => sql<boolean>`${g.held_on}::date <@ daterange(${sql.ref(from)}, ${sql.ref(to)}, '[]')`;
  const name = sql<string>`concat_ws(' ', q.first_name, q.last_name)`;
  const people = await db.selectFrom('participant as p').leftJoin('mandate as d', 'd.id', 'p.mandate_id').leftJoin('person as q', 'q.id', 'd.person_id').leftJoin('person_account as a', 'a.person_id', 'd.person_id')
    .leftJoin('council_office as o', (j) => j.onRef('o.mandate_id', '=', 'd.id').on(onTheDay('o.starts_on', 'o.ends_on')))
    .selectAll('p').select([sql<string>`coalesce(p.guest_name, ${name})`.as('name'), 'o.office', 'a.user_id']).where('p.meeting_id', '=', meetingId).execute();
  const absences = await db.selectFrom('item_absence').selectAll().where('meeting_id', '=', meetingId).execute();
  const voters = await sql<{ item_id: string; participant_id: string }>`select v.item_id, v.participant_id from item_voter v join agenda_item i on i.id = v.item_id where i.meeting_id = ${meetingId}`.execute(db);
  const affected = await sql<{ item_id: string; participant_id: string; own_case: boolean }>`select item_id, participant_id, own_case from br_affected where meeting_id = ${meetingId}`.execute(db);
  const voted = await db.selectFrom('resolution').select('id').where('meeting_id', '=', meetingId).orderBy('resolution_year').orderBy('resolution_no').execute();
  const resolutions = await resolutionsOf(db, organizationId, voted.map((r) => r.id));
  const cases = await casesOf(db, organizationId, [...new Set(items.map((i) => i.case_id).filter((c) => c !== null))], today, g.held_on);
  const files = await db.selectFrom('attachment as t').innerJoin('file as f', 'f.id', 't.file_id').select(['t.kind', 't.employer_secret', 't.for_guests', 't.created_at', 't.item_id', 'f.id', 'f.name', 'f.mime_type', 'f.size_bytes'])
    .where((eb) => eb.or([eb('t.meeting_id', '=', meetingId), ...(items.length ? [eb('t.item_id', 'in', items.map((i) => i.id))] : [])])).orderBy('t.created_at').orderBy('f.id').execute();
  // § 35: the council decides again on the same matter, once the week is over or earlier (see the vote in routes/br/resolutions.ts).
  const resting = await db.selectFrom('resolution as r').innerJoin('agenda_item as i', 'i.id', 'r.item_id').innerJoin('meeting as m', 'm.id', 'r.meeting_id').select(['r.id', 'r.resolution_year', 'r.resolution_no', 'i.case_id', 'm.held_on'])
    .where('r.organization_id', '=', organizationId).where('r.suspended_on', '<=', g.held_on).where(({ not, exists, selectFrom }) => not(exists(selectFrom('resolution as x').select('x.id').whereRef('x.confirms_id', '=', 'r.id')))).orderBy('r.resolution_year').orderBy('r.resolution_no').execute();
  const notes = await db.selectFrom('minutes_note').selectAll().where('meeting_id', '=', meetingId).orderBy('created_at').orderBy('id').execute();
  const staff = await db.selectFrom('mandate as d').innerJoin('person as q', 'q.id', 'd.person_id').select(['d.id', name.as('name')]).where('d.term_id', '=', g.term_id).where('d.kind', '=', 'office').where(onTheDay('d.starts_on', 'd.ends_on')).execute();
  const council = await db.selectFrom('organization').select('name').where('id', '=', organizationId).executeTakeFirstOrThrow();

  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  const order = (s: Seat) => ['chair', 'deputy', 'member', 'stand_in'].indexOf(s.role) + 1 || 9;
  const attendance = people.filter((p) => p.role !== 'stand_in' || p.reply !== 'no' || p.present).map((p): Seat => {
    const reasons = items.map((i) => absences.find((a) => a.item_id === i.id && a.participant_id === p.id)?.reason);
    const left = reasons.indexOf('left');
    return {
      participantId: p.id, mandateId: p.mandate_id, name: p.name, role: (p.role === 'guest' ? p.guest_kind! : p.role === 'member' ? (p.office ?? 'member') : 'stand_in') satisfies SeatRole, standsFor: nameOf(p.stands_for), onlyItemId: p.only_item_id,
      declined: p.reply === 'no', present: p.present, mode: p.mode, fromItemId: reasons.includes('late') ? (items[reasons.lastIndexOf('late') + 1]?.id ?? null) : null, untilItemId: left > 0 ? items[left - 1]!.id : left < 0 && p.gone ? (items.at(-1)?.id ?? null) : null,
      confirmation: p.confirmation, confirmedAt: p.confirmed_at?.toISOString() ?? null, own: !!userId && p.user_id === userId,
    };
  }).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'de') || a.participantId.localeCompare(b.participantId));
  const voting = attendance.filter((s) => ['chair', 'deputy', 'member', 'stand_in'].includes(s.role));

  const session: Session = {
    meetingId: g.id, opened: !!m, cancelled: !!g.cancelled_at, kind: g.kind, today, heldOn: g.held_on, startsAt: hhmm(g.starts_at)!, place: g.place, remoteAllowed: g.remote_allowed,
    begunAt: hhmm(m?.begun_at ?? null), endedAt: hhmm(m?.ended_at ?? null), leaderMandateId: m?.leader_mandate_id ?? null, writerMandateId: m?.writer_mandate_id ?? null, general: text(m?.general_encrypted ?? null),
    writers: [...new Map([...voting.map((s) => [s.mandateId!, s.name] as const), ...staff.map((s) => [s.id, s.name] as const)]).entries()].map(([mandateId, n]) => ({ mandateId, name: n })),
    seats: g.seats, base: g.base, attendance, whole: true,
    items: items.map((i) => {
      const voterIds = voters.rows.filter((v) => v.item_id === i.id).map((v) => v.participant_id).sort((a, b) => attendance.findIndex((s) => s.participantId === a) - attendance.findIndex((s) => s.participantId === b));
      return {
        id: i.id, position: i.position, title: i.title, goal: i.goal, majority: i.majority, announced: !!i.announced_at, addedOn: i.added_on, late: i.announced_late, javVotes: i.jav_votes, dropped: !!i.dropped_at,
        admission: i.admit_present === null ? null : { yes: i.admit_yes!, present: i.admit_present },
        admitted: (!!i.announced_at && !i.announced_late && i.admit_present === null) || (i.admit_present !== null && i.admit_yes === i.admit_present && 2 * i.admit_present >= g.base && i.admit_present >= voterIds.length),
        restricted: false, text: text(i.result_encrypted), proposal: text(i.proposal_encrypted), papers: files.filter((f) => f.item_id === i.id).map(attachmentDto), case: cases.get(i.case_id ?? '') ?? null,
        absences: absences.filter((a) => a.item_id === i.id).map((a) => ({ participantId: a.participant_id, reason: a.reason })).sort((a, b) => a.participantId.localeCompare(b.participantId)),
        affectedIds: affected.rows.filter((a) => a.item_id === i.id).map((a) => a.participant_id), ownCaseIds: affected.rows.filter((a) => a.item_id === i.id && a.own_case).map((a) => a.participant_id), affectedNote: text(i.affected_note_encrypted), voterIds, voters: voterIds.length, quorum: 2 * voterIds.length >= g.base, resolutions: resolutions.filter((r) => r.itemId === i.id).map(({ case_id: _, ...r }) => r),
        again: resting.filter((r) => r.case_id === i.case_id).map((r) => ({ id: r.id, number: numberText(r.resolution_year, r.resolution_no), needsAgreement: g.held_on <= addDays(r.held_on, 7) && !endsWithinRest(cases.get(i.case_id ?? '')?.periods ?? [], addDays(r.held_on, 7)) })), version: versionOf(i.updated_at),
      };
    }),
    gaps: [], notes: notes.map((n) => ({ id: n.id, kind: n.kind, raisedBy: n.raised_by, raisedOn: n.raised_on, text: decrypt(n.text_encrypted), createdAt: n.created_at.toISOString() })),
    scan: files.filter((f) => f.kind === ('signed_minutes' satisfies AttachmentKind)).map(attachmentDto),
    print: null, signature: m?.signed_on ? { on: m.signed_on, chairId: m.signer_chair!, secondId: m.signer_second!, originalPlace: m.original_place! } : null, version: versionOf(m?.updated_at),
  };
  if (m) {
    const missing = {
      leader: !m.leader_mandate_id, attendance: attendance.some((s) => s.present === null), begun_at: !m.begun_at, ended_at: !m.ended_at, confirmation: voting.some((s) => s.mode === 'remote' && !s.confirmedAt),
      item_without_result: session.items.some(openItem),
    };
    session.gaps = (Object.keys(missing) as Session['gaps']).filter((k) => missing[k]);
  }
  if (m?.print_hash) session.print = { no: m.print_no, at: m.printed_at!.toISOString(), fingerprint: m.print_hash.slice(0, 12), current: hashOf(paperOf(session, council.name)) === m.print_hash };
  return session;
}
/** Announced for a resolution, and neither a vote nor a word says what became of it. */
const openItem = (i: SessionItem) => i.goal === 'resolution' && !i.dropped && !i.resolutions.length && !i.text;

/** The meeting with attendance, votes, notes and what § 34 (1) BetrVG still wants, as far as the actor may read it. */
export async function sessionOf(db: Db, actor: Actor, meetingId: string): Promise<Session> {
  const s = await load(db, actor.organizationId, actor.userId, meetingId);
  if (can(actor, 'cases', 'read')) return s;
  // A draft wording can name somebody on any item; everything else is held back where the item is about a case.
  const items = s.items.map((i) => (i.case
    ? { ...i, restricted: true, text: null, proposal: null, papers: [], case: null, again: [], affectedIds: [], ownCaseIds: [], affectedNote: null, voterIds: [], absences: i.absences.filter((a) => a.reason !== 'affected'), resolutions: i.resolutions.map((r) => ({ ...r, wording: null })) }
    : { ...i, proposal: null }));
  const whole = !s.items.some((i) => i.case);
  const about = (itemId: string | null) => s.items.some((i) => i.id === itemId && i.case);
  // Also who is affected stays inside: a stand-in for the item of a case would name them. Free texts can speak of any item.
  return {
    ...s, whole, items, attendance: s.attendance.map((a) => (about(a.onlyItemId) && !a.own ? { ...a, standsFor: null } : a)),
    ...(!whole && { general: null, notes: s.notes.map((n) => ({ ...n, text: null })), scan: [] }),
  };
}

/**
 * What the paper says, and nothing else: the PDF is drawn from this and the fingerprint is taken over it, so a change of
 * anything printed makes the print outdated. Objections are attached to the minutes, never part of them (§ 34 (2)).
 */
export function paperOf(s: Session, council: string) {
  const who = (id: string | null) => s.writers.find((w) => w.mandateId === id)?.name ?? null;
  const at = (id: string | null) => s.items.find((i) => i.id === id)?.position ?? null;
  return {
    council, kind: s.kind, heldOn: s.heldOn, begunAt: s.begunAt, endedAt: s.endedAt, place: s.place, leader: who(s.leaderMandateId), writer: who(s.writerMandateId), general: s.general, seats: s.seats, base: s.base,
    attendance: s.attendance.map((a) => ({ id: a.participantId, name: a.name, role: a.role, standsFor: a.standsFor, only: at(a.onlyItemId), present: a.present, mode: a.mode, from: at(a.fromItemId), until: at(a.untilItemId), confirmation: a.confirmation, confirmedAt: a.confirmedAt })),
    items: s.items.map((i) => ({
      id: i.id, position: i.position, title: i.title, announced: i.announced, late: i.late, addedOn: i.addedOn, admission: i.admission, affectedNote: i.affectedNote, dropped: i.dropped, text: i.text, voters: i.voters, quorum: i.quorum,
      absent: i.absences.map((a) => ({ name: s.attendance.find((x) => x.participantId === a.participantId)?.name ?? '', reason: a.reason })), papers: i.papers.map((p) => p.fileName), silent: i.case?.silent ?? [],
      resolutions: i.resolutions.map((r) => ({ number: r.number, wording: r.wording, yes: r.yes!, no: r.no!, abstained: r.abstained!, jav: r.jav, present: r.present!, base: r.base!, majority: r.majority!, adopted: r.adopted!, suspension: r.suspension && { by: r.suspension.by, on: r.suspension.on, restsUntil: r.suspension.restsUntil }, again: r.confirmsId, ...(r.bodyAgreed && { agreed: true }) })), // only where set: older prints keep their fingerprint
    })),
  };
}
export type MinutesPaper = ReturnType<typeof paperOf>;
export const hashOf = (p: MinutesPaper) => createHash('sha256').update(JSON.stringify(p)).digest('hex');

/** The meeting for the paper: everything, so only for somebody who may read all of it (or, for an excerpt, the items asked for). */
export async function paperFor(db: Db, actor: Actor, meetingId: string, itemIds?: string[]) {
  const s = await load(db, actor.organizationId, actor.userId, meetingId);
  if (!s.opened) throw refusal('vote_not_open');
  if (itemIds?.some((id) => !s.items.some((i) => i.id === id))) throw notFound('Tagesordnungspunkt');
  if (!can(actor, 'cases', 'read') && s.items.some((i) => i.case && (!itemIds || itemIds.includes(i.id)))) throw casesClosed();
  const org = await db.selectFrom('organization').select(['name', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
  const paper = paperOf(s, org.name);
  return { session: s, paper, hash: hashOf(paper), demo: org.is_demo };
}

/**
 * Holds the meeting for a change to its record, so that writes to one meeting follow each other and signing sees all of them.
 * `afterSigning`: objections, scans and suspensions are added to signed minutes.
 */
export async function lockSession(tx: Db, actor: Actor, meetingId: string, afterSigning = false): Promise<{ meeting: Selectable<MeetingTable>; minutes: Selectable<MinutesTable> }> {
  const meeting = await tx.selectFrom('meeting').selectAll().where('id', '=', meetingId).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
  if (!meeting) throw notFound('Sitzung');
  const minutes = await tx.selectFrom('minutes').selectAll().where('meeting_id', '=', meetingId).executeTakeFirst();
  if (!minutes) throw refusal('vote_not_open');
  if (minutes.signed_on && !afterSigning) throw refusal('record_signed');
  return { meeting, minutes };
}
