import { type Selectable, sql } from 'kysely';
import { numberText } from '../../shared/br/common.ts';
import { decrypt } from '../crypto.ts';
import type { Db } from '../db.ts';
import { type Actor, can } from '../policy.ts';
import type { CaseReplyTable, CouncilCaseTable } from './tables.ts';

/** Stands in free texts that the schema does not let be empty. */
const REMOVED = 'entfernt';
type Row = Record<string, unknown>;
const text = (v: string | null) => (v ? decrypt(v) : null);

/** Why a person cannot be anonymised yet: a running mandate, or a case that is open or held for a court case. `actor`: whoever reads it; that there is a case is for readers of cases only. */
export async function councilBlockers(db: Db, organizationId: string, personId: string, actor?: Actor) {
  const out: string[] = [];
  const mandate = await db.selectFrom('mandate').innerJoin('council_term', 'council_term.id', 'mandate.term_id').select('mandate.id').where('mandate.organization_id', '=', organizationId).where('person_id', '=', personId)
    .where('council_term.active', '=', true).where(sql<boolean>`coalesce(mandate.ends_on, council_term.ended_on, 'infinity') >= br_today(mandate.organization_id)`).limit(1).executeTakeFirst();
  if (mandate) out.push('Die Person hat ein laufendes Mandat.');
  const cases = await db.selectFrom('council_case').select(['case_year', 'case_no', 'closed_on']).where('organization_id', '=', organizationId).where('person_id', '=', personId)
    .where((eb) => eb.or([eb('closed_on', 'is', null), eb('hold_reason', 'is not', null)])).orderBy('case_year').orderBy('case_no').execute();
  if (cases.length && actor && !can(actor, 'cases', 'read')) return [...out, 'Im Betriebsrat ist dazu noch etwas offen. Frag den Vorsitz.'];
  for (const c of cases) out.push(`Anfrage ${numberText(c.case_year, c.case_no)} ist ${c.closed_on ? 'wegen eines Verfahrens gesperrt' : 'noch offen'}.`);
  return out;
}

/** Every stored file of these cases: on the case, on its letters, and the papers of the agenda items about it. */
export const caseFiles = (db: Db, caseIds: string[]) => db.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').leftJoin('case_reply as y', 'y.id', 'a.reply_id').leftJoin('agenda_item as i', 'i.id', 'a.item_id')
  .select(['a.file_id', 'a.kind', 'a.employer_secret', 'f.name', 'f.sha256', sql<string>`coalesce(a.case_id, y.case_id, i.case_id)`.as('case_id')])
  .where((eb) => eb.or([eb('a.case_id', 'in', caseIds), eb('y.case_id', 'in', caseIds), eb('i.case_id', 'in', caseIds)])).orderBy('a.created_at').execute();
/** What an applicant handed in: papers of the request and of the agenda, not letters and proofs. */
export const isApplication = (f: { kind: string }) => f.kind === 'request' || f.kind === 'paper';

/**
 * Empties a closed case for good: person, texts, reasons, files and the draft wording on the agenda. Number, kind and days
 * stay, so the numbering has no hole; votes and minutes are not touched. For the click on a retention proposal (l5) and for
 * the anonymisation of the person. The caller drops stored copies (dropCopies in gdpr/service.ts). Answers with the files removed.
 */
export async function eraseCase(tx: Db, organizationId: string, caseId: string) {
  await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
  await tx.updateTable('agenda_item').set({ proposal_encrypted: null }).where('organization_id', '=', organizationId).where('case_id', '=', caseId).where('proposal_encrypted', 'is not', null).execute();
  const files = await caseFiles(tx, [caseId]);
  if (files.length) await tx.deleteFrom('file').where('organization_id', '=', organizationId).where('id', 'in', files.map((f) => f.file_id)).execute();
  const kept = (column: string) => sql<string | null>`case when ${sql.ref(column)} is null then null else ${REMOVED} end`;
  await tx.updateTable('case_reply').set({ reasons_encrypted: null, delivered_to: kept('delivered_to'), proof_note: kept('proof_note'), voided_reason: kept('voided_reason'), erased_at: new Date() }).where('organization_id', '=', organizationId).where('case_id', '=', caseId).execute();
  await tx.updateTable('council_case').set({
    person_id: null, affected_mandate_id: null, department: null, note_encrypted: null, documents_note_encrypted: null,
    closed_reason: kept('closed_reason'), extension_note: kept('extension_note'), due_set_by: kept('due_set_by'), erased_at: new Date(),
  }).where('organization_id', '=', organizationId).where('id', '=', caseId).execute();
  await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
  return files.length;
}

/**
 * Repeats an erasure that a restored backup has undone. If the backup still has the case open or held, person, texts and
 * files go all the same and the case waits for its end. Answers whether there was anything to repeat.
 */
export async function eraseCaseAgain(tx: Db, organizationId: string, caseId: string, filesOnly: boolean) {
  const c = await tx.selectFrom('council_case').select(['closed_on', 'hold_reason', 'erased_at', 'person_id', 'note_encrypted']).where('organization_id', '=', organizationId).where('id', '=', caseId).forUpdate().executeTakeFirst();
  if (!c || c.erased_at) return false;
  const files = (await caseFiles(tx, [caseId])).filter((f) => !filesOnly || isApplication(f)).map((f) => f.file_id);
  if (!filesOnly && c.closed_on && !c.hold_reason) await eraseCase(tx, organizationId, caseId);
  else {
    if (files.length) await tx.deleteFrom('file').where('organization_id', '=', organizationId).where('id', 'in', files).execute();
    if (filesOnly || (!files.length && !c.person_id && !c.note_encrypted)) return files.length > 0;
    await tx.updateTable('council_case').set({ person_id: null, affected_mandate_id: null, department: null, note_encrypted: null, documents_note_encrypted: null }).where('id', '=', caseId).execute();
  }
  return true;
}

/** The council's part of an anonymisation: closed cases are emptied, ended mandates keep place and days, the account goes. */
export async function anonymiseCouncil(tx: Db, organizationId: string, personId: string) {
  const cases = await tx.selectFrom('council_case').select(['id', 'closed_on', 'hold_reason']).where('organization_id', '=', organizationId).where('person_id', '=', personId).execute();
  for (const c of cases) {
    if (c.closed_on && !c.hold_reason) await eraseCase(tx, organizationId, c.id);
    // Only after a restore: the backup still has it open or held. Its free texts go, the case waits for its end.
    else await tx.updateTable('council_case').set({ note_encrypted: null, documents_note_encrypted: null, department: null }).where('id', '=', c.id).execute();
  }
  const mandates = (await tx.updateTable('mandate').set({ gender: null, end_reason: null }).where('organization_id', '=', organizationId).where('person_id', '=', personId).returning('id').execute()).map((m) => m.id);
  if (mandates.length) await tx.deleteFrom('absence').where('mandate_id', 'in', mandates).execute();
  const account = await tx.deleteFrom('person_account').where('organization_id', '=', organizationId).where('person_id', '=', personId).returning('user_id').executeTakeFirst();
  if (!account) return;
  await tx.deleteFrom('session').where('user_id', '=', account.user_id).execute();
  await sql`update personal_token set revoked_at = now() where user_id = ${account.user_id} and revoked_at is null`.execute(tx);
  await tx.deleteFrom('webauthn_credential').where('user_id', '=', account.user_id).execute();
  await tx.deleteFrom('oidc_identity').where('user_id', '=', account.user_id).execute();
  // The row stays, because entries of others point at it; name, address and every way to sign in go.
  await tx.updateTable('app_user').set({ name: 'Anonymisiert', email: `anonym-${account.user_id}@invalid`, status: 'disabled', password_hash: null, invite_token_hash: null, reset_token_hash: null, totp_secret_encrypted: null, totp_pending_secret_encrypted: null, totp_enabled_at: null, updated_at: new Date() }).where('id', '=', account.user_id).execute();
}

const CASE_LABELS: Partial<Record<keyof CouncilCaseTable, string>> = {
  kind: 'Art', department: 'Abteilung', effective_on: 'Geplant zum', received_on: 'Eingang', received_at: 'Uhrzeit', received_by: 'Angenommen von', chair_prevented: 'Vorsitz verhindert', receiver_entitled: 'Durfte für den Betriebsrat annehmen', reached_chair_on: 'Beim Vorsitz am',
  documents: 'Unterlagen', completed_on: 'Unterlagen vollständig am', provisional_on: 'Vorläufige Maßnahme am', extended_to: 'Verlängert bis', extended_on: 'Verlängerung vereinbart am', extension_note: 'Nachweis der Verlängerung',
  due_on: 'Gesetzter letzter Tag', due_set_by: 'Gesetzt von', closed_on: 'Abgeschlossen am', closed_as: 'Abgeschlossen als', closed_reason: 'Grund', dismissed_on: 'Kündigung zugegangen am', hold_reason: 'Löschsperre', created_at: 'Eingetragen am',
};
const REPLY_LABELS: Partial<Record<keyof CaseReplyTable, string>> = {
  kind: 'Antwort', covers: 'Betrifft', addressed_to: 'Gerichtet an', grounds: 'Gründe (Nummern des Gesetzes)', written_on: 'Geschrieben am', delivered_on: 'Zugegangen am', delivered_at: 'Uhrzeit', delivered_to: 'Angenommen von', proof: 'Nachweis', proof_note: 'Notiz zum Nachweis', voided_at: 'Ungültig seit', voided_reason: 'Grund',
};
const named = (row: object, labels: Record<string, string>) => Object.fromEntries(Object.entries(labels).map(([k, label]) => [label, (row as Row)[k] ?? null]));

/** Tables of the council in the Art. 15 export, with everything they hold about one person. */
export const COUNCIL_ART15_TABLES = ['council_case', 'case_reply', 'mandate', 'council_office', 'absence', 'participant', 'person_account'];

/** Sections and files about one person for the Art. 15 export. Files the employer marked as secret are named, not enclosed (§ 79 BetrVG). */
export async function councilExport(db: Db, organizationId: string, personId: string) {
  const cases = await db.selectFrom('council_case').selectAll().where('organization_id', '=', organizationId).where('person_id', '=', personId).orderBy('case_year').orderBy('case_no').execute();
  const ids = cases.map((c) => c.id);
  const number = (id: string) => { const c = cases.find((x) => x.id === id)!; return numberText(c.case_year, c.case_no); };
  const none = Promise.resolve([] as never[]);
  const replies: Selectable<CaseReplyTable>[] = ids.length ? await db.selectFrom('case_reply').selectAll().where('case_id', 'in', ids).orderBy('written_on').execute() : [];
  const resolutions = ids.length ? await db.selectFrom('resolution as r').innerJoin('agenda_item as i', 'i.id', 'r.item_id').innerJoin('meeting as g', 'g.id', 'r.meeting_id').selectAll('r').select(['i.case_id', 'g.held_on']).where('i.case_id', 'in', ids).orderBy('r.resolution_year').orderBy('r.resolution_no').execute() : await none;
  const drafts = ids.length ? await db.selectFrom('agenda_item').select(['case_id', 'title', 'proposal_encrypted']).where('case_id', 'in', ids).where('proposal_encrypted', 'is not', null).execute() : await none;
  const attached = ids.length ? await caseFiles(db, ids) : [];
  const mandates = await db.selectFrom('mandate').innerJoin('council_term', 'council_term.id', 'mandate.term_id').selectAll('mandate').select('council_term.starts_on as term').where('mandate.organization_id', '=', organizationId).where('person_id', '=', personId).orderBy('mandate.starts_on').execute();
  const mids = mandates.map((m) => m.id);
  const [offices, absences, seats, account] = await Promise.all([
    mids.length ? db.selectFrom('council_office').selectAll().where('mandate_id', 'in', mids).orderBy('starts_on').execute() : none,
    mids.length ? db.selectFrom('absence').selectAll().where('mandate_id', 'in', mids).orderBy('starts_on').execute() : none,
    mids.length ? db.selectFrom('participant as p').innerJoin('meeting as g', 'g.id', 'p.meeting_id').selectAll('p').select('g.held_on').where('p.mandate_id', 'in', mids).orderBy('g.held_on').execute() : none,
    db.selectFrom('person_account').innerJoin('app_user', 'app_user.id', 'person_account.user_id').select(['app_user.email', 'app_user.name', 'app_user.last_login_at', 'person_account.created_at']).where('person_account.organization_id', '=', organizationId).where('person_id', '=', personId).execute(),
  ]);
  const sections: [string, Row[]][] = [
    ['Personalfälle', cases.map((c) => ({ Nummer: number(c.id), ...named(c, CASE_LABELS), Notiz: text(c.note_encrypted), 'Notiz zu den Unterlagen': text(c.documents_note_encrypted) }))],
    ['Antworten an den Arbeitgeber', replies.map((r) => ({ Personalfall: number(r.case_id), ...named(r, REPLY_LABELS), Begründung: text(r.reasons_encrypted) }))],
    ['Beschlüsse dazu', [
      ...resolutions.map((r) => ({ Personalfall: number(r.case_id!), Nummer: numberText(r.resolution_year, r.resolution_no), Tag: r.held_on, Wortlaut: text(r.wording_encrypted), Ja: r.votes_yes, Nein: r.votes_no, Enthaltung: r.votes_abstained, Angenommen: r.adopted })),
      ...drafts.map((d) => ({ Personalfall: number(d.case_id!), Entwurf: text(d.proposal_encrypted) })),
    ]],
    ['Dateien der Personalfälle', attached.map((a) => ({ Personalfall: number(a.case_id), Datei: a.name, Beigelegt: a.employer_secret ? 'nein, vom Arbeitgeber ausdrücklich als geheim gekennzeichnet (§ 79 BetrVG)' : 'ja' }))],
    ['Mandate', mandates.map((m) => ({ Art: m.kind, 'Amtszeit ab': m.term, Von: m.starts_on, Bis: m.ends_on, Grund: m.end_reason, Liste: m.list_label, Platz: m.list_place, Stimmen: m.votes, Geschlecht: m.gender }))],
    ['Ämter', offices.map((o) => ({ Amt: o.office, Von: o.starts_on, Bis: o.ends_on }))],
    ['Abwesenheiten', absences.map((a) => ({ Von: a.starts_on, Bis: a.ends_on, Grund: a.reason }))],
    ['Sitzungen', seats.map((p) => ({ Tag: p.held_on, Als: p.role, Eingeladen: p.invited_at, Antwort: p.reply, Grund: p.reply_reason, Anwesend: p.present, Zugeschaltet: p.mode === 'remote' ? true : null, Bestätigung: p.confirmation }))],
    ['Zugang', account.map((a) => ({ Name: a.name, 'E-Mail': a.email, Angelegt: a.created_at, 'Letzte Anmeldung': a.last_login_at }))],
  ];
  return { sections, files: attached.filter((a) => !a.employer_secret).map((a) => ({ name: a.name, sha256: a.sha256 })) };
}
