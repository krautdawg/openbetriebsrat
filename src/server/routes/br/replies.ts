import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { deliveryInput, reasonBody, reply as replySchema, replyInput, replyPatch } from '../../../shared/br/cases.ts';
import { attachment, fileParam, idParam, numberText } from '../../../shared/br/common.ts';
import { addDays, formatDate } from '../../../shared/dates.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { type CaseRecord, caseView, councilPlace } from '../../br/access.ts';
import { endsWithinRest, loadReply, periodsFor, PROOF_NOTE, type ReplyRecord } from '../../br/cases.ts';
import { refusal } from '../../br/refusals.ts';
import { decrypt, encrypt } from '../../crypto.ts';
import type { Db } from '../../db.ts';
import { getBlob, putBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, sendFile } from '../../http/upload.ts';
import { assertCanAdd } from '../../limits.ts';
import { renderReplyLetter } from '../../pdf/br/letter.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';
import { attach, invalid, openCase } from './cases.ts';

const tags = ['cases'];

/** Answers to the employer: from an adopted resolution, as a letter on paper, done only with a recorded delivery. */
export const replyRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  async function find(tx: Db, actor: Actor, id: string) {
    const r = await tx.selectFrom('case_reply').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!r) throw notFound('Antwort');
    return r;
  }
  /** The case first, then the letter: closing the case and entering a delivery wait for each other. */
  async function lock(tx: Db, actor: Actor, id: string) {
    const c = await openCase(tx, actor, (await find(tx, actor, id)).case_id);
    if (c.closed_on) throw refusal('case_closed');
    return { c, r: await tx.selectFrom('case_reply').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow() };
  }
  const log = (tx: Db, actor: Actor, r: Pick<ReplyRecord, 'id'>, personId: string | null, action: string, diff: unknown) => audit(tx, actor.organizationId, actor, { action: `case_reply.${action}`, entityType: 'case_reply', entityId: r.id, personId, diff });
  /** A letter is not older than the vote it comes from; so its delivery is not either. */
  async function assertDay(tx: Db, organizationId: string, resolutionId: string | null | undefined, writtenOn: string) {
    const vote = resolutionId ? await tx.selectFrom('resolution as r').innerJoin('meeting as m', 'm.id', 'r.meeting_id').select('m.held_on').where('r.id', '=', resolutionId).where('r.organization_id', '=', organizationId).executeTakeFirst() : undefined;
    if (vote && writtenOn < vote.held_on) throw invalid('writtenOn', 'Der Brief kann nicht älter sein als der Beschluss.');
  }
  /**
   * § 35: whether a letter may go out on this day. After the second vote its resolution is gone; while it rests the letter
   * waits, unless the period of the request ends within the rest. Then the council decides (design.md, open question 9).
   */
  async function assertSendable(tx: Db, c: CaseRecord, r: ReplyRecord, day: string) {
    if (!r.resolution_id) return;
    const v = await tx.selectFrom('resolution as r').innerJoin('meeting as m', 'm.id', 'r.meeting_id').leftJoin('resolution as x', 'x.confirms_id', 'r.id').leftJoin('meeting as n', 'n.id', 'x.meeting_id')
      .select(['r.suspended_on', 'm.held_on', 'n.held_on as replaced_on']).where('r.id', '=', r.resolution_id).executeTakeFirstOrThrow();
    if (v.replaced_on && day >= v.replaced_on) throw refusal('resolution_replaced');
    const rests = addDays(v.held_on, 7);
    if (!v.suspended_on || day < v.suspended_on || day > rests) return;
    const periods = periodsFor(c, await tx.selectFrom('case_reply').selectAll().where('case_id', '=', c.id).execute(), await councilPlace(tx, c.organization_id), await orgToday(tx, c.organization_id));
    if (!endsWithinRest(periods, rests)) throw refusal('resolution_rests', `Der Beschluss ruht bis ${formatDate(rests)}.`);
  }
  const numbers = (grounds: number[]) => [...new Set(grounds)].sort();

  app.post('/cases/:id/replies', { config: { right: 'cases:write' }, schema: { tags, summary: 'Antwort aus einem Beschluss vorbereiten', params: idParam, body: replyInput, response: { 201: replySchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    const b = req.body;
    const r = await db.transaction().execute(async (tx) => {
      const c = await openCase(tx, actor, req.params.id);
      if (c.closed_on) throw refusal('case_closed');
      const writtenOn = b.writtenOn ?? await orgToday(tx, actor.organizationId);
      // A resolution of another council is none of this case: the guard refuses it before the foreign key does.
      await assertDay(tx, actor.organizationId, b.resolutionId, writtenOn);
      const row = await tx.insertInto('case_reply').values({
        organization_id: actor.organizationId, case_id: c.id, kind: b.kind, covers: b.covers, addressed_to: b.addressedTo ?? null, resolution_id: b.resolutionId ?? null, grounds: numbers(b.grounds),
        reasons_encrypted: b.reasons ? encrypt(b.reasons) : null, written_on: writtenOn, created_by: actor.userId,
      }).returning('id').executeTakeFirstOrThrow();
      await log(tx, actor, row, c.person_id, 'created', { kind: [null, b.kind], covers: [null, b.covers], grounds: [null, numbers(b.grounds)] });
      return loadReply(tx, row.id);
    });
    setETag(reply, r.version);
    return reply.status(201).send(r);
  });

  app.patch('/replies/:id', { config: { right: 'cases:write' }, schema: { tags, summary: 'Antwort ändern, solange kein Zugang eingetragen ist (mit If-Match)', params: idParam, body: replyPatch, response: { 200: replySchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    const b = req.body;
    const out = await db.transaction().execute(async (tx) => {
      const { c, r } = await lock(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(r.updated_at));
      if (r.delivered_on || r.voided_at) throw refusal('reply_delivered');
      await assertDay(tx, actor.organizationId, b.resolutionId === undefined ? r.resolution_id : b.resolutionId, b.writtenOn ?? r.written_on);
      const same = b.reasons !== undefined && (r.reasons_encrypted ? decrypt(r.reasons_encrypted) : null) === b.reasons;
      const set = Object.fromEntries(Object.entries({
        kind: b.kind, covers: b.covers, addressed_to: b.addressedTo, resolution_id: b.resolutionId, grounds: b.grounds && numbers(b.grounds), written_on: b.writtenOn,
        reasons_encrypted: b.reasons === undefined || same ? undefined : b.reasons && encrypt(b.reasons),
      }).filter(([, v]) => v !== undefined));
      const diff = diffOf(r as unknown as Record<string, unknown>, set, new Set(['reasons_encrypted', 'addressed_to']));
      if (Object.keys(diff).length) {
        await tx.updateTable('case_reply').set(set).where('id', '=', r.id).execute();
        await log(tx, actor, r, c.person_id, 'updated', diff);
      }
      return loadReply(tx, r.id);
    });
    setETag(reply, out.version);
    return out;
  });

  app.get('/replies/:id/letter.pdf', { config: { right: 'cases:read' }, schema: { tags, summary: 'Brief zum Ausdrucken und Unterschreiben (PDF)', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    const r = await find(db, actor, req.params.id);
    const c = await caseView(db, actor, r.case_id, 'letter');
    if (r.voided_at) throw new Problem(409, 'reply-void', 'Dieser Brief ist für ungültig erklärt.', 'Schreib einen neuen.');
    if (!r.delivered_on) await assertSendable(db, c, r, await orgToday(db, actor.organizationId));
    const org = await db.selectFrom('organization').select(['name', 'street', 'postal_code', 'city', 'email', 'is_demo']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const { employer_name } = await db.selectFrom('council_settings').select('employer_name').where('organization_id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const person = c.person_id ? await db.selectFrom('person').select(['first_name', 'last_name']).where('id', '=', c.person_id).executeTakeFirst() : undefined;
    const vote = r.resolution_id ? await db.selectFrom('resolution as r').innerJoin('meeting as m', 'm.id', 'r.meeting_id').select('m.held_on').where('r.id', '=', r.resolution_id).executeTakeFirst() : undefined;
    // The chair signs, or the deputy while nobody holds the chair (§ 26 (2) BetrVG); by hand on the paper it can be another one.
    const signer = await db.selectFrom('council_office as o').innerJoin('mandate as m', 'm.id', 'o.mandate_id').innerJoin('person as p', 'p.id', 'm.person_id').select(['p.first_name', 'p.last_name', 'o.office'])
      .where('o.organization_id', '=', actor.organizationId).where(sql<boolean>`br_today(o.organization_id) <@ (daterange(o.starts_on, o.ends_on, '[]') * daterange(m.starts_on, m.ends_on, '[]'))`).orderBy('o.office').limit(1).executeTakeFirst();
    const pdf = await renderReplyLetter({
      council: { name: org.name, street: org.street, postalCode: org.postal_code, city: org.city, email: org.email }, employer: employer_name, number: numberText(c.case_year, c.case_no), kind: c.kind, receivedOn: c.received_on,
      personName: person ? [person.first_name, person.last_name].filter(Boolean).join(' ') : null, reply: await loadReply(db, r.id), resolvedOn: vote?.held_on ?? null,
      signer: signer ? { name: [signer.first_name, signer.last_name].filter(Boolean).join(' '), office: signer.office } : null, demo: org.is_demo,
    });
    return sendFile(reply, { name: `Antwort-${numberText(c.case_year, c.case_no).replace('/', '-')}.pdf`, mime_type: 'application/pdf' }, pdf, true);
  });

  app.put('/replies/:id/delivery', { config: { right: 'cases:write' }, schema: { tags, summary: 'Zugang beim Arbeitgeber eintragen: Tag, Person, Nachweis (mit If-Match)', params: idParam, body: deliveryInput, response: { 200: replySchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    const b = req.body;
    const out = await db.transaction().execute(async (tx) => {
      const { c, r } = await lock(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(r.updated_at));
      if (r.delivered_on || r.voided_at) throw refusal('reply_delivered');
      if (b.deliveredOn < r.written_on) throw invalid('deliveredOn', `Der Brief trägt den ${formatDate(r.written_on)}. Berichtige zuerst sein Datum.`);
      await assertSendable(tx, c, r, b.deliveredOn);
      if (b.proof === 'other' && (b.proofNote?.length ?? 0) < 3) throw invalid('proofNote', 'Schreib dazu, worin der Nachweis besteht.');
      if (b.proofNote && b.proofNote.length < 3) throw invalid('proofNote', 'Mindestens 3 Zeichen.');
      await tx.updateTable('case_reply').set({ delivered_on: b.deliveredOn, delivered_at: b.deliveredAt ?? null, delivered_to: b.deliveredTo, proof: b.proof, proof_note: b.proofNote ?? PROOF_NOTE[b.proof as keyof typeof PROOF_NOTE] }).where('id', '=', r.id).execute();
      await log(tx, actor, r, c.person_id, 'delivered', { delivered_on: [null, b.deliveredOn], proof: [null, b.proof] });
      return loadReply(tx, r.id);
    });
    setETag(reply, out.version);
    return out;
  });

  app.post('/replies/:id/files', { config: { right: 'cases:write' }, schema: { tags, summary: 'Nachweis des Zugangs ablegen', params: idParam, response: { 201: attachment } } }, async (req, reply) => {
    const actor = requireActor(req);
    const bytes = bytesOf(req.body);
    const file = await db.transaction().execute(async (tx) => {
      const { c, r } = await lock(tx, actor, req.params.id);
      await assertCanAdd(tx, actor.organizationId, 'file', bytes.length);
      const f = await attach(tx, actor, req, bytes, await putBlob(bytes), { reply_id: r.id }, 'proof');
      await log(tx, actor, r, c.person_id, 'file_added', { kind: [null, 'proof'] });
      return f;
    });
    return reply.status(201).send(file);
  });

  app.get('/replies/:id/files/:fileId', { config: { right: 'cases:read' }, schema: { tags, summary: 'Nachweis des Zugangs abrufen', params: fileParam } }, async (req, reply) => {
    const actor = requireActor(req);
    const r = await find(db, actor, req.params.id);
    await caseView(db, actor, r.case_id, 'file');
    const f = await db.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').select(['f.name', 'f.mime_type', 'f.sha256']).where('a.reply_id', '=', r.id).where('f.id', '=', req.params.fileId).executeTakeFirst();
    if (!f) throw notFound('Datei');
    return sendFile(reply, f, await getBlob(f.sha256), true);
  });

  app.post('/replies/:id/void', { config: { right: 'cases:write' }, schema: { tags, summary: 'Antwort mit Grund für ungültig erklären', params: idParam, body: reasonBody, response: { 200: replySchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    const out = await db.transaction().execute(async (tx) => {
      const { c, r } = await lock(tx, actor, req.params.id);
      if (r.voided_at) throw new Problem(409, 'reply-void', 'Dieser Brief ist für ungültig erklärt.', 'Schreib einen neuen.');
      await tx.updateTable('case_reply').set({ voided_at: new Date(), voided_reason: req.body.reason }).where('id', '=', r.id).execute();
      await log(tx, actor, r, c.person_id, 'voided', { delivered_on: [r.delivered_on, null] });
      return loadReply(tx, r.id);
    });
    setETag(reply, out.version);
    return out;
  });
};
