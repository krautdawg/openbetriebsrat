import { type Selectable, sql } from 'kysely';
import { KINDS_102, numberText } from '../../shared/br/common.ts';
import type { Erased, RetentionProposal } from '../../shared/br/retention.ts';
import { addMonthsKeepDay } from '../../shared/dates.ts';
import { audit } from '../audit.ts';
import { decrypt, encrypt } from '../crypto.ts';
import type { Db } from '../db.ts';
import { anonymise, anonymiseBlockers, dropCopies, lockErasures } from '../gdpr/service.ts';
import { versionOf } from '../http/concurrency.ts';
import { notFound, Problem } from '../http/problem.ts';
import type { Actor } from '../policy.ts';
import { orgToday } from '../tenant.ts';
import { caseFiles, eraseCase, isApplication } from './gdpr.ts';
import { refusal } from './refusals.ts';
import type { CouncilCaseTable } from './tables.ts';

type Case = Pick<Selectable<CouncilCaseTable>, 'id' | 'case_year' | 'case_no' | 'kind' | 'closed_on' | 'dismissed_on' | 'review_on' | 'updated_at'>;

/** When a closed case comes up, and why (design section 3.7). A review day set by "Behalten" only moves it back. */
function dueOf(c: Case, hasFiles: boolean, today: string): RetentionProposal | null {
  const closedOn = c.closed_on!, dismissal = c.kind === 'protected_person' || (KINDS_102 as readonly string[]).includes(c.kind);
  const at = (dueOn: string, reason: RetentionProposal['reason']): RetentionProposal => {
    const kept = c.review_on !== null && c.review_on >= dueOn;
    return { caseId: c.id, number: numberText(c.case_year, c.case_no), kind: c.kind, closedOn, dueOn: kept ? c.review_on! : dueOn, reason: kept ? 'kept_before' : reason, version: versionOf(c.updated_at) };
  };
  const whole = dismissal && c.dismissed_on ? at(addMonthsKeepDay(c.dismissed_on, 7), 'seven_months_after_dismissal')
    : at(addMonthsKeepDay(closedOn, 6), dismissal ? 'dismissal_day_missing' : 'six_months_after_closing');
  if (whole.dueOn <= today) return whole;
  // The papers of an applicant are for the decision; the case itself stays its six months.
  return c.kind === 'hiring' && hasFiles && c.review_on === null ? at(closedOn, 'hiring_files') : null;
}

const columns = ['id', 'case_year', 'case_no', 'kind', 'closed_on', 'dismissed_on', 'review_on', 'updated_at', 'hold_reason'] as const;

/** Closed cases that are due today (design section 3.7), for the page and the overview. */
export async function retentionProposals(db: Db, organizationId: string): Promise<RetentionProposal[]> {
  const cases = await db.selectFrom('council_case').select(columns).where('organization_id', '=', organizationId).where('closed_on', 'is not', null).where('erased_at', 'is', null).where('hold_reason', 'is', null).execute();
  if (!cases.length) return [];
  const today = await orgToday(db, organizationId);
  const papers = new Set((await caseFiles(db, cases.map((c) => c.id))).filter(isApplication).map((f) => f.case_id));
  return cases.flatMap((c) => dueOf(c, papers.has(c.id), today) ?? []).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.number.localeCompare(b.number));
}

export const heldCases = async (db: Db, organizationId: string) => (await db.selectFrom('council_case').select(columns).where('organization_id', '=', organizationId).where('closed_on', 'is not', null).where('hold_reason', 'is not', null).orderBy('case_year').orderBy('case_no').execute())
  .map((c) => ({ caseId: c.id, number: numberText(c.case_year, c.case_no), holdReason: c.hold_reason! }));

/** The case, locked, with its proposal; refuses where nothing is proposed. */
async function due(tx: Db, organizationId: string, caseId: string) {
  const c = await tx.selectFrom('council_case').selectAll().where('id', '=', caseId).where('organization_id', '=', organizationId).forUpdate().executeTakeFirst();
  if (!c) throw notFound('Anfrage');
  if (c.erased_at) throw refusal('case_erased');
  if (c.hold_reason) throw new Problem(409, 'case-held', 'Zu diesem Vorgang ist ein Verfahren eingetragen.', 'Solange es läuft, wird nichts gelöscht.');
  const files = await caseFiles(tx, [c.id]);
  const p = c.closed_on ? dueOf(c, files.some(isApplication), await orgToday(tx, organizationId)) : null;
  if (!p) throw new Problem(409, 'case-not-due', 'Dieser Vorgang steht noch nicht zum Löschen an.', c.closed_on ? undefined : 'Er ist noch offen.');
  return { c, p, files };
}

/** Keeps a due case for six more months. The reason stands in the note of the case, which goes with the case; the log names only the day. */
export async function keepCase(tx: Db, actor: Actor, caseId: string, reason: string): Promise<RetentionProposal> {
  const { c, p } = await due(tx, actor.organizationId, caseId);
  const today = await orgToday(tx, actor.organizationId), until = addMonthsKeepDay(today, 6);
  const [y, m, d] = today.split('-');
  const note = [c.note_encrypted && decrypt(c.note_encrypted), `Behalten am ${d}.${m}.${y}: ${reason}`].filter(Boolean).join('\n');
  const after = await tx.updateTable('council_case').set({ review_on: until, note_encrypted: encrypt(note) }).where('id', '=', c.id).returning('updated_at').executeTakeFirstOrThrow();
  await audit(tx, actor.organizationId, actor, { action: 'case.kept', entityType: 'council_case', entityId: c.id, personId: c.person_id, diff: { reviewOn: [c.review_on, until] } });
  return { ...p, dueOn: until, reason: 'kept_before', version: versionOf(after.updated_at) };
}

/** Anything else that names this person: then the record stays. */
async function hasOtherRecords(tx: Db, personId: string) {
  const { rows: [r] } = await sql<{ any: boolean }>`select exists (select from council_case where person_id = ${personId}) or exists (select from mandate where person_id = ${personId})
    or exists (select from person_account where person_id = ${personId}) or exists (select from task where person_id = ${personId}) or exists (select from file where person_id = ${personId})
    or exists (select from delivery where person_id = ${personId}) or exists (select from consent where person_id = ${personId}) as any`.execute(tx);
  return !!r?.any;
}

/** Erases a due case for good, or only the papers of a hiring. `anonymised` goes into the erasure file after the commit. */
export async function eraseDue(tx: Db, actor: Actor, caseId: string, only?: 'files'): Promise<{ answer: Erased; anonymised: string | null }> {
  const org = actor.organizationId;
  await lockErasures(tx, org);
  const { c, p, files } = await due(tx, org, caseId);
  const answer = { number: p.number, kind: c.kind, personAnonymised: false };
  if (only === 'files') {
    const papers = files.filter(isApplication).map((f) => f.file_id);
    if (c.kind !== 'hiring' || !papers.length) throw new Problem(409, 'case-not-due', 'Zu diesem Vorgang gibt es keine Bewerbungsunterlagen mehr.');
    await tx.deleteFrom('file').where('organization_id', '=', org).where('id', 'in', papers).execute();
    await dropCopies(tx, org);
    await tx.insertInto('erasure_log').values({ organization_id: org, case_id: c.id, files_only: true }).execute();
    await audit(tx, org, actor, { action: 'case.files_erased', entityType: 'council_case', entityId: c.id, personId: c.person_id, diff: { files: [papers.length, 0] } });
    return { answer: { ...answer, files: papers.length }, anonymised: null };
  }
  // A click on an old page must not take a case whose papers alone were due.
  if (p.reason === 'hiring_files') throw new Problem(409, 'case-not-due', 'Dieser Vorgang steht noch nicht zum Löschen an.', 'Fällig sind bisher nur die Bewerbungsunterlagen.');
  const replies = (await tx.selectFrom('case_reply').select('id').where('case_id', '=', c.id).execute()).map((r) => r.id);
  const gone = await eraseCase(tx, org, c.id);
  // The log keeps who did what and when, not the values.
  await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
  await tx.updateTable('audit_event').set({ diff: null }).where('organization_id', '=', org).where('entity_id', 'in', [c.id, ...replies, ...files.map((f) => f.file_id)]).where('diff', 'is not', null).execute();
  await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
  await dropCopies(tx, org);
  await tx.insertInto('erasure_log').values({ organization_id: org, case_id: c.id }).execute();
  const person = c.person_id;
  const anonymised = person && !(await hasOtherRecords(tx, person)) && !(await anonymiseBlockers(tx, org, person)).length ? person : null;
  await audit(tx, org, actor, { action: 'case.erased', entityType: 'council_case', entityId: c.id, diff: { files: [gone, 0] } });
  if (anonymised) {
    await anonymise(tx, org, anonymised);
    await audit(tx, org, actor, { action: 'person.anonymised', entityType: 'person', entityId: anonymised });
  }
  return { answer: { ...answer, personAnonymised: !!anonymised, files: gone }, anonymised };
}
