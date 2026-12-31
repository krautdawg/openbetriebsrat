import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { caseAgenda, caseAgendaAnswer, caseClose, caseDetail, caseFileQuery, caseInput, type CasePatch, casePatch, caseQuery, caseRow, caseSearch, reasonBody } from '../../../shared/br/cases.ts';
import { attachment, type CaseKind, fileParam, idParam, KINDS_99, page } from '../../../shared/br/common.ts';
import { urgencyOpen } from '../../../shared/br/deadline.ts';
import { formatDate } from '../../../shared/dates.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { assertNotOwnCase, type CaseRecord, caseView, councilPlace, repliesOf } from '../../br/access.ts';
import { attachmentDto, caseDetailOf, caseRows, dealings, frozen, periodsFor } from '../../br/cases.ts';
import { addCaseToMeeting } from '../../br/meetings.ts';
import { findOrCreatePerson } from '../../br/people.ts';
import { refusal } from '../../br/refusals.ts';
import type { CouncilCaseTable } from '../../br/tables.ts';
import { decrypt, encrypt } from '../../crypto.ts';
import type { Db } from '../../db.ts';
import { dropFile, getBlob, putBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, sendFile, uploadName } from '../../http/upload.ts';
import { assertCanAdd } from '../../limits.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['cases'];
type Headers = { headers: Record<string, string | string[] | undefined> };
export const invalid = (field: string, message: string) => new Problem(422, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field, message }] });

/** Opens a case to change it: the look is logged like any other, then the row is locked. */
export async function openCase(tx: Db, actor: Actor, id: string): Promise<CaseRecord> {
  await caseView(tx, actor, id);
  await assertNotOwnCase(tx, actor, id);
  return tx.selectFrom('council_case').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
}
/** Takes an uploaded file to a case or a letter; its name can hold a name and stays out of the log. */
export async function attach(tx: Db, actor: Actor, req: Headers, bytes: Buffer, sha256: string, to: { case_id: string } | { reply_id: string }, kind: 'request' | 'extension' | 'proof', employerSecret = false) {
  const mime = String(req.headers['x-file-type'] ?? '').slice(0, 100).replace(/[^\w.+/-]/g, '') || 'application/octet-stream';
  const f = await tx.insertInto('file').values({ organization_id: actor.organizationId, folder_id: null, person_id: null, retain_until: null, sha256, size_bytes: bytes.length, mime_type: mime, name: uploadName(req, undefined), purpose: 'record', uploaded_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
  const a = await tx.insertInto('attachment').values({ file_id: f.id, organization_id: actor.organizationId, kind, employer_secret: employerSecret, ...to }).returningAll().executeTakeFirstOrThrow();
  return attachmentDto({ ...a, name: f.name, mime_type: f.mime_type, size_bytes: f.size_bytes });
}

/** Free texts and names: the log says that they changed, never what they say. */
const MASKED = new Set(['person_id', 'department', 'documents_note_encrypted', 'extension_note', 'due_set_by', 'note_encrypted', 'hold_reason', 'affected_mandate_id']);
const PAST = [['receivedOn', 'received_on'], ['reachedChairOn', 'reached_chair_on'], ['completedOn', 'completed_on'], ['extendedOn', 'extended_on'], ['provisionalOn', 'provisional_on'], ['dismissedOn', 'dismissed_on']] as const;
type Columns = Partial<Pick<CaseRecord, keyof CouncilCaseTable>>;

/** The columns of a body. A fact that no longer fits another one goes with it, unless the body names it itself: then the table refuses. */
async function columnsOf(tx: Db, actor: Actor, b: CasePatch, before?: CaseRecord): Promise<Columns> {
  const today = await orgToday(tx, actor.organizationId);
  for (const [field] of PAST) if (b[field] && b[field] > today) throw invalid(field, 'Dieser Tag liegt in der Zukunft.');
  for (const m of [b.affectedMandateId, b.responsibleMandateId]) if (m && !(await tx.selectFrom('mandate').select('id').where('id', '=', m).where('organization_id', '=', actor.organizationId).executeTakeFirst())) throw notFound('Mandat');
  const set: Columns = {
    kind: b.kind, department: b.department, effective_on: b.effectiveOn, received_on: b.receivedOn, received_at: b.receivedAt, received_by: b.receivedBy, chair_prevented: b.chairPrevented, receiver_entitled: b.receiverEntitled, reached_chair_on: b.reachedChairOn,
    documents: b.documents, completed_on: b.completedOn, provisional_on: b.provisionalOn, extended_to: b.extendedTo, extended_on: b.extendedOn, extension_note: b.extensionNote, due_on: b.dueOn, due_set_by: b.dueSetBy,
    affected_mandate_id: b.affectedMandateId, responsible_mandate_id: b.responsibleMandateId, dismissed_on: b.dismissedOn, hold_reason: b.holdReason,
    documents_note_encrypted: b.documentsNote === undefined ? undefined : b.documentsNote && encrypt(b.documentsNote), note_encrypted: b.note === undefined ? undefined : b.note && encrypt(b.note),
  };
  // An encrypted text is new bytes each time: the same words are no change.
  for (const k of ['documents_note_encrypted', 'note_encrypted'] as const) if (before?.[k] && set[k] && decrypt(before[k]) === decrypt(set[k])) delete set[k];
  if (b.person !== undefined) {
    const p = b.person && await findOrCreatePerson(tx, actor.organizationId, b.person);
    if (p?.created) await audit(tx, actor.organizationId, actor, { action: 'person.created', entityType: 'person', entityId: p.id });
    set.person_id = p?.id ?? null;
  }
  const now = <K extends keyof Columns>(k: K) => (set[k] === undefined ? before?.[k] : set[k]);
  const drop = (...keys: (keyof Columns)[]) => { for (const k of keys) if (set[k] === undefined && before?.[k] != null) Object.assign(set, { [k]: null }); };
  if (!now('received_on')) drop('received_at', 'reached_chair_on', 'completed_on');
  if (now('received_by') !== 'deputy') drop('chair_prevented');
  const messenger = now('received_by') === 'other' || (now('received_by') === 'deputy' && now('chair_prevented') === false);
  if (!messenger) drop('receiver_entitled');
  if (!messenger || now('receiver_entitled')) drop('reached_chair_on');
  if (now('documents') !== 'complete') drop('completed_on');
  if (!(KINDS_99 as readonly CaseKind[]).includes(now('kind')!)) drop('provisional_on');
  drop(...(now('kind') === 'other' ? ['extended_to', 'extended_on', 'extension_note'] as const : ['due_on', 'due_set_by'] as const));
  return Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined));
}

/** Requests of the employer (design section 2). Every look at one goes through caseView (br/access.ts), which logs it. */
export const caseRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);
  const own = (organizationId: string) => db.selectFrom('council_case').selectAll().where('organization_id', '=', organizationId);
  const log = (tx: Db, actor: Actor, c: Pick<CaseRecord, 'id' | 'person_id'>, action: string, diff?: unknown) => audit(tx, actor.organizationId, actor, { action: `council_case.${action}`, entityType: 'council_case', entityId: c.id, personId: c.person_id, diff });

  app.get('/cases', { config: { right: 'cases:read' }, schema: { tags, summary: 'Anfragen des Arbeitgebers, nach Dringlichkeit, mit Initialen statt Namen', querystring: caseQuery, response: { 200: page(caseRow) } } }, async (req) => {
    const { organizationId } = requireActor(req);
    const q = req.query;
    let cases = own(organizationId);
    if (q.kind) cases = cases.where('kind', '=', q.kind);
    if (q.open !== undefined) cases = cases.where('closed_on', q.open ? 'is' : 'is not', null);
    // shortcut: the order is calculated, so every case is read for each page; enough for some thousand cases, then page the closed ones in SQL.
    const rows = (await caseRows(db, organizationId, await cases.execute())).filter((r) => !q.group || r.group === q.group);
    // The cursor is the last row seen. If it has left the list, start again: better a row twice than a deadline missed.
    const from = q.cursor ? rows.findIndex((r) => r.id === q.cursor) + 1 : 0;
    const items = rows.slice(from, from + q.limit);
    return { items, next: from + q.limit < rows.length ? items.at(-1)!.id : null };
  });

  app.post('/cases/search', { config: { right: 'cases:read' }, schema: { tags, summary: 'Anfragen zu einem Namen (der Name steht nicht im Protokoll)', body: caseSearch, response: { 200: z.array(caseRow) } } }, async (req) => {
    const actor = requireActor(req);
    const words = req.body.name.split(/\s+/).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
    const found = await own(actor.organizationId).where('person_id', 'in', (eb) => eb.selectFrom('person').select('id').where('organization_id', '=', actor.organizationId)
      .where((p) => p.and(words.map((w) => p(sql<string>`concat_ws(' ', first_name, last_name)`, 'ilike', w))))).orderBy('created_at', 'desc').limit(200).execute();
    await audit(db, actor.organizationId, actor, { action: 'case.searched', entityType: 'council_case' });
    return caseRows(db, actor.organizationId, found);
  });

  app.post('/cases', { config: { right: 'cases:write' }, schema: { tags, summary: 'Anfrage eintragen; außer der Art darf alles fehlen', body: caseInput, response: { 201: caseDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    await assertCanAdd(db, actor.organizationId, 'case');
    const c = await db.transaction().execute(async (tx) => {
      const set = await columnsOf(tx, actor, req.body);
      const year = Number((await orgToday(tx, actor.organizationId)).slice(0, 4));
      const row = await tx.insertInto('council_case').values({ ...set, kind: req.body.kind, organization_id: actor.organizationId, case_year: year, case_no: sql<number>`br_next_number(${actor.organizationId}, 'case', ${year})`, calculation: null, created_by: actor.userId } as never).returning(['id', 'person_id']).executeTakeFirstOrThrow();
      await log(tx, actor, row, 'created', { kind: [null, req.body.kind], received_on: [null, req.body.receivedOn ?? null] });
      return caseDetailOf(tx, actor.organizationId, row.id);
    });
    setETag(reply, c.version);
    return reply.status(201).send(c);
  });

  app.get('/cases/:id', { config: { right: 'cases:read' }, schema: { tags, summary: 'Eine Anfrage mit Fristen, Antworten und Dateien; der Blick wird protokolliert', params: idParam, response: { 200: caseDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { id } = await caseView(db, actor, req.params.id);
    const c = await caseDetailOf(db, actor.organizationId, id);
    setETag(reply, c.version);
    return c;
  });

  app.patch('/cases/:id', { config: { right: 'cases:write' }, schema: { tags, summary: 'Anfrage ergänzen oder berichtigen (mit If-Match)', params: idParam, body: casePatch, response: { 200: caseDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const c = await db.transaction().execute(async (tx) => {
      const before = await openCase(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.closed_on && Object.keys(req.body).some((k) => !['dismissedOn', 'holdReason'].includes(k))) throw refusal('case_closed');
      if (before.erased_at) throw refusal('case_erased');
      const set = await columnsOf(tx, actor, req.body, before);
      const diff = diffOf(before as unknown as Record<string, unknown>, set, MASKED);
      if (Object.keys(diff).length) {
        await tx.updateTable('council_case').set(set as never).where('id', '=', before.id).execute();
        await log(tx, actor, { id: before.id, person_id: set.person_id ?? before.person_id }, 'updated', diff);
      }
      return caseDetailOf(tx, actor.organizationId, before.id);
    });
    setETag(reply, c.version);
    return c;
  });

  // The item and its audit entry are written by addCaseToMeeting (l3), in this transaction.
  app.post('/cases/:id/agenda', { config: { right: 'cases:write' }, schema: { tags, summary: 'Anfrage auf die Tagesordnung einer Sitzung setzen, mit neutralem Titel', params: idParam, body: caseAgenda, response: { 201: caseAgendaAnswer } } }, async (req, reply) => {
    const actor = requireActor(req);
    const item = await db.transaction().execute(async (tx) => {
      if ((await openCase(tx, actor, req.params.id)).closed_on) throw refusal('case_closed');
      return addCaseToMeeting(tx, actor, req.params.id, req.body);
    });
    return reply.status(201).send(item);
  });

  app.post('/cases/:id/close', { config: { right: 'cases:write' }, schema: { tags, summary: 'Anfrage abschließen; „beantwortet“ nur mit eingetragenem Zugang, bei laufender Frist „ohne Stellungnahme“ nur mit Beschluss', params: idParam, body: caseClose, response: { 200: caseDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { as, reason } = req.body;
    const c = await db.transaction().execute(async (tx) => {
      const before = await openCase(tx, actor, req.params.id);
      if (before.closed_on) throw refusal('case_closed');
      if (as !== 'answered' && (reason?.length ?? 0) < 3) throw invalid('reason', 'Bitte schreib kurz, warum.');
      const today = await orgToday(tx, actor.organizationId);
      const place = await councilPlace(tx, actor.organizationId);
      const replies = await tx.selectFrom('case_reply').selectAll().where('case_id', '=', before.id).execute();
      const periods = periodsFor(before, replies, place, today);
      if (as === 'answered' && urgencyOpen(repliesOf(replies), before.provisional_on) && (reason?.length ?? 0) < 3) throw invalid('reason', 'Die Dringlichkeit ist nicht bestritten. Schreib kurz, warum Ihr trotzdem abschließt.');
      // A letter to an authority is no answer to the employer, so the table alone does not see this one.
      if (as === 'answered' && periods.some((p) => !p.answeredOn)) throw refusal('delivery_missing');
      // "Expired" takes a case off every list: only once the last day is known and over.
      const open = periods.find((p) => !p.answeredOn && p.state !== 'passed');
      if (as === 'passed' && (open || !periods.length)) throw new Problem(409, 'still-running', 'Diese Frist ist noch nicht abgelaufen.', open?.endsOn ? `Der letzte Tag nach Euren Angaben ist der ${formatDate(open.endsOn)}.` : 'Ihr letzter Tag steht nicht fest.');
      // § 33: saying nothing has a legal effect while the period runs, so the council decides it, not whoever closes the case.
      if (as === 'no_statement' && open && !(await dealings(tx, [before.id])).votes.some((v) => v.adopted && !v.replaced)) throw new Problem(409, 'no-statement-resolution', 'Die Frist läuft noch.', 'Ohne Beschluss lässt sich die Anfrage nicht als „Bewusst ohne Stellungnahme“ abschließen. Stimmt in einer Sitzung darüber ab oder wartet den letzten Tag ab.');
      await tx.updateTable('council_case').set({ closed_on: today, closed_as: as, closed_reason: reason ?? null, calculation: frozen(periods, place.land) }).where('id', '=', before.id).execute();
      await log(tx, actor, before, 'closed', { closed_as: [null, as] });
      return caseDetailOf(tx, actor.organizationId, before.id);
    });
    setETag(reply, c.version);
    return c;
  });

  app.post('/cases/:id/reopen', { config: { right: 'council:write' }, schema: { tags, summary: 'Abgeschlossene Anfrage mit Grund wieder öffnen (Vorsitz)', params: idParam, body: reasonBody, response: { 200: caseDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const c = await db.transaction().execute(async (tx) => {
      const before = await openCase(tx, actor, req.params.id);
      if (!before.closed_on) throw new Problem(409, 'case-open', 'Dieser Vorgang ist offen.');
      if (before.erased_at) throw refusal('case_erased');
      // The reason can hold a name, so it goes to the encrypted note and not into the log.
      const said = `Wieder geöffnet am ${formatDate(await orgToday(tx, actor.organizationId))}: ${req.body.reason}`;
      const note = [before.note_encrypted && decrypt(before.note_encrypted), said].filter(Boolean).join('\n');
      await tx.updateTable('council_case').set({ closed_on: null, closed_as: null, closed_reason: null, calculation: null, review_on: null, note_encrypted: encrypt(note) }).where('id', '=', before.id).execute();
      await log(tx, actor, before, 'reopened', { closed_as: [before.closed_as, null] });
      return caseDetailOf(tx, actor.organizationId, before.id);
    });
    setETag(reply, c.version);
    return c;
  });

  app.post('/cases/:id/files', { config: { right: 'cases:write' }, schema: { tags, summary: 'Datei zur Anfrage ablegen: das Schreiben oder die Verlängerung', params: idParam, querystring: caseFileQuery, response: { 201: attachment } } }, async (req, reply) => {
    const actor = requireActor(req);
    const bytes = bytesOf(req.body);
    const { kind, employerSecret } = req.query;
    const file = await db.transaction().execute(async (tx) => {
      const c = await openCase(tx, actor, req.params.id);
      if (c.closed_on) throw refusal('case_closed');
      await assertCanAdd(tx, actor.organizationId, 'file', bytes.length);
      const f = await attach(tx, actor, req, bytes, await putBlob(bytes), { case_id: c.id }, kind, employerSecret);
      await log(tx, actor, c, 'file_added', { kind: [null, kind], employer_secret: [null, employerSecret] });
      return f;
    });
    return reply.status(201).send(file);
  });

  const stored = (tx: Db, caseId: string, fileId: string) => tx.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').select(['f.id', 'f.name', 'f.mime_type', 'f.sha256', 'a.kind']).where('a.case_id', '=', caseId).where('f.id', '=', fileId).executeTakeFirst();

  app.get('/cases/:id/files/:fileId', { config: { right: 'cases:read' }, schema: { tags, summary: 'Datei einer Anfrage; der Abruf wird protokolliert', params: fileParam } }, async (req, reply) => {
    const c = await caseView(db, requireActor(req), req.params.id, 'file');
    const f = await stored(db, c.id, req.params.fileId);
    if (!f) throw notFound('Datei');
    return sendFile(reply, f, await getBlob(f.sha256), true);
  });

  app.delete('/cases/:id/files/:fileId', { config: { right: 'cases:write' }, schema: { tags, summary: 'Datei einer offenen Anfrage löschen', params: fileParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const c = await openCase(tx, actor, req.params.id);
      if (c.closed_on) throw refusal('case_closed');
      const f = await stored(tx, c.id, req.params.fileId);
      if (!f) throw notFound('Datei');
      if (!(await dropFile(tx, f.id))) throw new Problem(409, 'file-kept', 'Für diese Datei gilt eine Löschsperre.');
      await log(tx, actor, c, 'file_deleted', { kind: [f.kind, null] });
    });
    return reply.status(204).send(null);
  });
};
