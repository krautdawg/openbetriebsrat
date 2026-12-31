import type { Selectable } from 'kysely';
import { z } from 'zod';
import { casePeriod, type CaseDetail, type CasePeriod, type CaseRow, type NextStep, type Reply } from '../../shared/br/cases.ts';
import { type Attachment, KINDS_99, type Land, LANDS, numberText, type Proof } from '../../shared/br/common.ts';
import { answeredOn, byUrgency, type Facts, groupOf, type Missing, officeHoursCount, periodsOf, type Place, type Reply as Answer, stateOf, urgencyOpen, wordOf } from '../../shared/br/deadline.ts';
import { addDays } from '../../shared/dates.ts';
import { decrypt } from '../crypto.ts';
import type { Db } from '../db.ts';
import { versionOf } from '../http/concurrency.ts';
import { orgToday } from '../tenant.ts';
import { type CaseRecord, councilPlace, factsOf, repliesOf } from './access.ts';
import type { AttachmentTable, CaseReplyTable } from './tables.ts';

export type ReplyRecord = Selectable<CaseReplyTable>;
type Rows = readonly Pick<ReplyRecord, 'kind' | 'covers' | 'delivered_on' | 'delivered_at' | 'voided_at' | 'addressed_to' | 'resolution_id'>[];
const text = (v: string | null) => (v ? decrypt(v) : null);

export const livePeriods = (facts: Facts, place: Place, today: string, answers: readonly Answer[]): CasePeriod[] =>
  periodsOf(facts, place).map((p) => ({ ...p, state: stateOf(p, today, answers), answeredOn: answeredOn(p, answers) ?? null, officeHours: officeHoursCount(p, answers, place.closesAt), word: wordOf(p, facts.kind, today, answers) }));

/** What `council_case.calculation` keeps when a case is closed: days and rule keys, never text. */
export const frozen = (periods: CasePeriod[], land: Land) => JSON.stringify({ land, periods });
const kept = z.object({ land: z.enum(LANDS), periods: z.array(casePeriod) });
/** The periods of a case: as they stood when it was closed, else calculated for today. */
export function periodsFor(c: CaseRecord, replies: Rows, place: Place, today: string): CasePeriod[] {
  if (c.closed_on) {
    const then = kept.safeParse(c.calculation);
    if (then.success) return then.data.periods;
  }
  return livePeriods(factsOf(c, replies), place, today, repliesOf(replies));
}

/** § 35: whether an open period of the request ends within the rest. The suspension does not extend it, so the council need not wait. */
export const endsWithinRest = (periods: readonly CasePeriod[], restsUntil: string) => periods.some((p) => !p.answeredOn && p.actBy && p.actBy <= restsUntil);

/** Missing facts somebody on the council can enter; the others follow from the law or from days already passed. */
const TO_ENTER: Missing[] = ['receipt', 'receiver', 'chair_prevented', 'receiver_entitled', 'reached_chair', 'kind'];

export interface ItemRow { id: string; case_id: string | null; meeting_id: string; position: number; title: string; held_on: string }
export interface VoteRow { id: string; case_id: string | null; resolution_year: number; resolution_no: number; adopted: boolean; suspended_on: string | null; held_on: string; replaced: boolean; item_id: string }

/** Eingang ergänzen → Unterlagen anfordern → Dringlichkeit → Tagesordnung → Beschluss → Antwort → Zugang (design section 6). */
export function nextStep(c: CaseRecord, periods: CasePeriod[], replies: Rows, items: readonly Pick<ItemRow, 'id'>[], votes: readonly Pick<VoteRow, 'id' | 'adopted' | 'replaced' | 'item_id'>[]): NextStep {
  if (c.closed_on) return 'none';
  // A letter from a resolution that a second vote has replaced (§ 35) goes nowhere any more.
  const live = replies.filter((r) => !r.voided_at && (r.delivered_on || !votes.some((v) => v.id === r.resolution_id && v.replaced))), answers = repliesOf(replies);
  const undelivered = live.some((r) => !r.delivered_on), urgent = urgencyOpen(answers, c.provisional_on);
  if (periods.some((p) => p.missing.some((m) => TO_ENTER.includes(m))) || (c.kind !== 'other' && c.documents === 'unknown')) return 'complete_facts';
  if (c.documents === 'incomplete' && c.kind !== 'other' && !live.some((r) => r.kind === 'ask_documents')) return 'ask_documents';
  if (urgent && !live.some((r) => r.kind === 'dispute_urgency' && !r.delivered_on)) return 'dispute_urgency';
  if (undelivered) return 'enter_delivery';
  const answered = periods.length ? periods.every((p) => p.answeredOn) : answers.some((r) => r.deliveredOn && r.kind !== 'ask_documents');
  if (answered) return 'close';
  if (votes.some((v) => v.adopted && !v.replaced)) return 'write_reply';
  if (periods.length && periods.every((p) => p.answeredOn || p.state === 'passed')) return 'close';
  return items.some((i) => !votes.some((v) => v.item_id === i.id)) ? 'record_resolution' : 'put_on_agenda';
}

/** Agenda items and votes of these cases; items taken off and cancelled meetings are left out. */
export async function dealings(db: Db, caseIds: string[]): Promise<{ items: ItemRow[]; votes: VoteRow[] }> {
  if (!caseIds.length) return { items: [], votes: [] };
  const base = db.selectFrom('agenda_item as i').innerJoin('meeting as m', 'm.id', 'i.meeting_id').where('i.case_id', 'in', caseIds);
  const items = await base.where('i.dropped_at', 'is', null).where('m.cancelled_at', 'is', null).where((eb) => eb.or([eb('i.via_agent', '=', false), eb('i.adopted_at', 'is not', null)]))
    .select(['i.id', 'i.case_id', 'i.meeting_id', 'i.position', 'i.title', 'm.held_on']).orderBy('m.held_on').orderBy('i.position').execute();
  const votes = await base.innerJoin('resolution as r', 'r.item_id', 'i.id')
    .select(['r.id', 'i.case_id', 'r.resolution_year', 'r.resolution_no', 'r.adopted', 'r.suspended_on', 'm.held_on', 'r.item_id'])
    .select((eb) => eb.exists(eb.selectFrom('resolution as x').select('x.id').whereRef('x.confirms_id', '=', 'r.id')).$castTo<boolean>().as('replaced'))
    .orderBy('r.resolution_year').orderBy('r.resolution_no').execute();
  return { items, votes };
}

const initial = (s: string | null) => (s?.trim() ? `${[...s.trim()][0]!.toLocaleUpperCase('de')}.` : '');

/** The rows of a list of cases with periods, group and next step, most urgent first, closed ones last; initials instead of names. */
export async function caseRows(db: Db, organizationId: string, cases: CaseRecord[]): Promise<CaseRow[]> {
  if (!cases.length) return [];
  const ids = cases.map((c) => c.id), people = cases.flatMap((c) => c.person_id ?? []);
  const place = await councilPlace(db, organizationId), today = await orgToday(db, organizationId);
  const replies = await db.selectFrom('case_reply').selectAll().where('case_id', 'in', ids).execute();
  const { items, votes } = await dealings(db, ids);
  const names = new Map(people.length ? (await db.selectFrom('person').select(['id', 'first_name', 'last_name']).where('id', 'in', people).execute()).map((p) => [p.id, `${initial(p.first_name)} ${initial(p.last_name)}`.trim()]) : []);
  const rows = cases.map((c): CaseRow => {
    const own = replies.filter((r) => r.case_id === c.id), dated = items.filter((i) => i.case_id === c.id), periods = periodsFor(c, own, place, today);
    const meeting = dated.at(-1);
    return {
      id: c.id, number: numberText(c.case_year, c.case_no), kind: c.kind, receivedOn: c.received_on, initials: (c.person_id && names.get(c.person_id)) || null, periods,
      group: c.closed_on ? 'done' : groupOf(periods, today, repliesOf(own), c.provisional_on), nextStep: nextStep(c, periods, own, dated, votes.filter((v) => v.case_id === c.id)),
      urgencyOpen: !c.closed_on && urgencyOpen(repliesOf(own), c.provisional_on), meeting: meeting ? { id: meeting.meeting_id, heldOn: meeting.held_on } : null, closedOn: c.closed_on, closedAs: c.closed_as,
    };
  });
  return rows.sort((a, b) => Number(!!a.closedOn) - Number(!!b.closedOn) || (a.closedOn && b.closedOn ? b.closedOn.localeCompare(a.closedOn) : byUrgency(a, b)) || a.number.localeCompare(b.number));
}

type FileRow = Selectable<AttachmentTable> & { name: string; mime_type: string; size_bytes: number };
export const attachmentDto = (f: FileRow): Attachment => ({ id: f.file_id, kind: f.kind, fileName: f.name, mimeType: f.mime_type, sizeBytes: Number(f.size_bytes), employerSecret: f.employer_secret, forGuests: f.for_guests, createdAt: f.created_at.toISOString() });
const filesOf = (db: Db, column: 'case_id' | 'reply_id', ids: string[]) => db.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id')
  .selectAll('a').select(['f.name', 'f.mime_type', 'f.size_bytes']).where(`a.${column}`, 'in', ids).orderBy('a.created_at').execute();

/** The table wants a note with every proof; where nobody wrote one it holds this, and the answer leaves it out. */
export const PROOF_NOTE: Record<Exclude<Proof, 'other'>, string> = { receipt_signed: 'Kopie mit Empfangsvermerk', email_answer: 'Antwort per E-Mail', witness: 'Zeuge bei der Übergabe' };

export const replyDto = (r: ReplyRecord, files: FileRow[]): Reply => ({
  id: r.id, kind: r.kind, covers: r.covers, addressedTo: r.addressed_to, resolutionId: r.resolution_id, grounds: r.grounds, reasons: text(r.reasons_encrypted), writtenOn: r.written_on,
  delivery: r.delivered_on ? { on: r.delivered_on, at: r.delivered_at?.slice(0, 5) ?? null, to: r.delivered_to!, proof: r.proof!, note: r.proof !== 'other' && r.proof_note === PROOF_NOTE[r.proof!] ? null : r.proof_note } : null,
  voided: r.voided_at ? { at: r.voided_at.toISOString(), reason: r.voided_reason! } : null, imported: !!r.import_id, files: files.filter((f) => f.reply_id === r.id).map(attachmentDto), version: versionOf(r.updated_at),
});
export const loadReply = async (db: Db, id: string): Promise<Reply> =>
  replyDto(await db.selectFrom('case_reply').selectAll().where('id', '=', id).executeTakeFirstOrThrow(), await filesOf(db, 'reply_id', [id]));

/** One case in full, with the name: hand it out only after caseView or a logged change. */
export async function caseDetailOf(db: Db, organizationId: string, id: string): Promise<CaseDetail> {
  const c = await db.selectFrom('council_case').selectAll().where('id', '=', id).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const [row] = await caseRows(db, organizationId, [c]);
  const person = c.person_id ? await db.selectFrom('person').select(['id', 'first_name', 'last_name']).where('id', '=', c.person_id).executeTakeFirst() : undefined;
  const replies = await db.selectFrom('case_reply').selectAll().where('case_id', '=', id).orderBy('created_at').orderBy('id').execute();
  const proofs = replies.length ? await filesOf(db, 'reply_id', replies.map((r) => r.id)) : [];
  const { items, votes } = await dealings(db, [id]);
  const settings = await db.selectFrom('council_settings').select(['over_twenty', 'land']).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  const readers = await db.selectFrom('audit_event').select((eb) => ['actor_label as name', eb.fn.max('at').as('at')]).where('organization_id', '=', organizationId)
    .where('entity_type', '=', 'council_case').where('entity_id', '=', id).where('action', '=', 'case.viewed').groupBy('actor_label').orderBy('at', 'desc').limit(20).execute();
  return {
    ...row!,
    person: person ? { id: person.id, name: [person.first_name, person.last_name].filter(Boolean).join(' ') } : null,
    department: c.department, effectiveOn: c.effective_on, receivedAt: c.received_at?.slice(0, 5) ?? null, receivedBy: c.received_by, chairPrevented: c.chair_prevented, receiverEntitled: c.receiver_entitled, reachedChairOn: c.reached_chair_on,
    documents: c.documents, documentsNote: text(c.documents_note_encrypted), completedOn: c.completed_on, provisionalOn: c.provisional_on, extendedTo: c.extended_to, extendedOn: c.extended_on, extensionNote: c.extension_note,
    dueOn: c.due_on, dueSetBy: c.due_set_by, affectedMandateId: c.affected_mandate_id, responsibleMandateId: c.responsible_mandate_id, note: text(c.note_encrypted),
    closedReason: c.closed_reason, dismissedOn: c.dismissed_on, holdReason: c.hold_reason, reviewOn: c.review_on, erased: !!c.erased_at, imported: !!c.import_id,
    smallCompany: !settings.over_twenty && (KINDS_99 as readonly string[]).includes(c.kind),
    items: items.map((i) => ({ id: i.id, meetingId: i.meeting_id, heldOn: i.held_on, position: i.position, title: i.title })),
    resolutions: votes.map((v) => ({ id: v.id, number: numberText(v.resolution_year, v.resolution_no), heldOn: v.held_on, adopted: v.adopted, suspendedOn: v.suspended_on, restsUntil: v.suspended_on ? addDays(v.held_on, 7) : null, replaced: v.replaced })),
    replies: replies.map((r) => replyDto(r, proofs)), files: (await filesOf(db, 'case_id', [id])).map(attachmentDto),
    readers: readers.map((r) => ({ name: r.name, at: new Date(r.at).toISOString() })), today: await orgToday(db, organizationId), land: kept.safeParse(c.closed_on && c.calculation).data?.land ?? settings.land, version: versionOf(c.updated_at),
  };
}
