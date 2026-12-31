import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { attachment, fileParam, idParam } from '../../../shared/br/common.ts';
import { confirmationInput, excerptQuery, minutesNote, minutesNoteInput, minutesPatch, seat, session, signatureInput } from '../../../shared/br/session.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { attachmentDto, casesClosed, lockSession, paperFor, sessionOf } from '../../br/minutes.ts';
import { refusal } from '../../br/refusals.ts';
import { encrypt } from '../../crypto.ts';
import { getBlob, putBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, sendFile, uploadName } from '../../http/upload.ts';
import { assertCanAdd } from '../../limits.ts';
import { renderMinutes } from '../../pdf/br/minutes.ts';
import { can, requirePermission } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['meetings'];
const pdfFile = (name: string) => ({ name: `${name}.pdf`, mime_type: 'application/pdf' });

/** Minutes after § 34 BetrVG: paper with two signatures, then closed for good. */
export const minutesRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  app.get('/meetings/:id/minutes', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Niederschrift mit Anwesenheit, Beschlüssen und dem, was noch fehlt', params: idParam, response: { 200: session } } }, async (req, reply) => {
    const s = await sessionOf(db, requireActor(req), req.params.id);
    setETag(reply, s.version);
    return s;
  });

  app.patch('/meetings/:id/minutes', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Zeiten, Leitung, Schriftführung und Allgemeines (mit If-Match)', params: idParam, body: minutesPatch, response: { 200: session } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params, b = req.body;
    const s = await db.transaction().execute(async (tx) => {
      const { minutes } = await lockSession(tx, actor, id);
      assertIfMatch(req, versionOf(minutes.updated_at));
      const now = await sessionOf(tx, actor, id);
      if (b.leaderMandateId && !now.attendance.some((a) => a.mandateId === b.leaderMandateId && ['chair', 'deputy', 'member', 'stand_in'].includes(a.role))) throw notFound('Mandat');
      if (b.writerMandateId && !now.writers.some((w) => w.mandateId === b.writerMandateId)) throw notFound('Mandat');
      const { general, ...plain } = b;
      if (general !== undefined && !now.whole && !can(actor, 'cases', 'read')) throw casesClosed();
      const diff = { ...diffOf<Record<string, unknown>>(now, plain), ...(general !== undefined && general !== now.general && { general: ['•••', '•••'] }) };
      if (Object.keys(diff).length) {
        await tx.updateTable('minutes').set({ begun_at: b.begunAt, ended_at: b.endedAt, leader_mandate_id: b.leaderMandateId, writer_mandate_id: b.writerMandateId, general_encrypted: general === undefined ? undefined : general && encrypt(general) }).where('meeting_id', '=', id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'minutes.updated', entityType: 'minutes', entityId: id, diff });
      }
      return sessionOf(tx, actor, id);
    });
    setETag(reply, s.version);
    return s;
  });

  app.put('/meetings/:id/confirmation', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Teilnahme per Video in Textform bestätigen: für sich, oder das Büro trägt ein, was jemand geschickt hat', params: idParam, body: confirmationInput, response: { 200: seat } } }, async (req) => {
    const actor = requireActor(req), { id } = req.params;
    return db.transaction().execute(async (tx) => {
      await lockSession(tx, actor, id);
      const { text, participantId } = req.body;
      if (participantId) requirePermission(actor, 'meetings', 'write');
      const mine = async () => (await sessionOf(tx, actor, id)).attendance.filter((a) => (participantId ? a.participantId === participantId : a.own));
      const own = (await mine()).find((a) => a.present && a.mode === 'remote');
      if (!own) throw new Problem(409, 'not-remote', 'Bestätigen kann nur, wer bei dieser Sitzung zugeschaltet war.');
      if (own.confirmedAt) throw refusal('confirmation_fixed');
      await tx.updateTable('participant').set({ confirmation: text, confirmed_at: new Date() }).where('id', '=', own.participantId).execute();
      await audit(tx, actor.organizationId, actor, { action: 'minutes.confirmed', entityType: 'minutes', entityId: id, diff: { confirmed: [false, true], ...(!own.own && { enteredForSomebody: [null, true] }) } });
      return (await mine()).find((a) => a.participantId === own.participantId)!;
    });
  });

  app.post('/meetings/:id/minutes/print', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Niederschrift drucken (PDF); merkt sich den Stand des Ausdrucks', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params;
    const out = await db.transaction().execute(async (tx) => {
      const { minutes, meeting } = await lockSession(tx, actor, id);
      const { paper, hash, demo } = await paperFor(tx, actor, id);
      const printNo = minutes.print_no + 1;
      await tx.updateTable('minutes').set({ print_no: printNo, print_hash: hash, printed_at: new Date() }).where('meeting_id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'minutes.printed', entityType: 'minutes', entityId: id, diff: { printNo: [minutes.print_no, printNo], fingerprint: [minutes.print_hash, hash] } });
      return { name: `Niederschrift-${meeting.held_on}-Ausdruck-${printNo}`, pdf: await renderMinutes({ paper, print: { no: printNo, fingerprint: hash.slice(0, 12) }, demo }) };
    });
    return sendFile(reply, pdfFile(out.name), out.pdf, true);
  });

  app.get('/meetings/:id/minutes/excerpt.pdf', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Auszug für Arbeitgeber oder Gewerkschaft: nur die Punkte, bei denen sie da waren (PDF)', params: idParam, querystring: excerptQuery } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params;
    const { paper, demo } = await paperFor(db, actor, id, req.query.itemIds);
    await audit(db, actor.organizationId, actor, { action: 'minutes.excerpt', entityType: 'minutes', entityId: id, diff: { items: [null, req.query.itemIds.length] } });
    return sendFile(reply, pdfFile(`Auszug-${paper.heldOn}`), await renderMinutes({ paper, itemIds: req.query.itemIds, demo }), true);
  });

  app.put('/meetings/:id/minutes/signature', { config: { right: 'council:write' }, schema: { tags, summary: 'Vermerken, wer den Ausdruck unterschrieben hat und wo das Original liegt (Vorsitz, mit If-Match)', params: idParam, body: signatureInput, response: { 200: session } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params, b = req.body;
    const s = await db.transaction().execute(async (tx) => {
      const { minutes, meeting } = await lockSession(tx, actor, id);
      assertIfMatch(req, versionOf(minutes.updated_at));
      const now = await sessionOf(tx, actor, id);
      // Afterwards nobody can add either any more, and § 34 (1) wants both in the minutes.
      const missing = now.gaps.filter((g) => g === 'attendance' || g === 'confirmation');
      if (missing.length) throw new Problem(409, 'minutes-incomplete', 'In der Niederschrift fehlt noch etwas, das sich nach der Unterschrift nicht mehr ergänzen lässt.', missing.includes('attendance') ? 'Trag für alle in der Liste ein, ob sie da waren.' : 'Es fehlt die Bestätigung einer zugeschalteten Person in Textform.');
      if (!now.print) throw new Problem(409, 'not-printed', 'Von dieser Niederschrift gibt es noch keinen Ausdruck.', 'Druck sie zuerst aus. Unterschrieben wird auf dem Papier.');
      if (!now.print.current) throw new Problem(409, 'print-outdated', 'Seit dem letzten Ausdruck hat sich die Niederschrift geändert.', 'Druck sie neu aus und lass den neuen Ausdruck unterschreiben.');
      // § 34 (1) sentence 2: the chair and one more member. In the chair's place signs whoever led the meeting.
      const wasThere = (m: string) => now.attendance.some((a) => a.mandateId === m && a.present && ['chair', 'deputy', 'member', 'stand_in'].includes(a.role));
      if (b.chairId !== minutes.leader_mandate_id || !wasThere(b.chairId) || !wasThere(b.secondId)) {
        throw new Problem(409, 'signer-unsuitable', 'Diese beiden können die Niederschrift nicht unterschreiben.', 'Es unterschreiben, wer die Sitzung geleitet hat, und ein weiteres Mitglied, das dabei war.');
      }
      if (b.signedOn < meeting.held_on || b.signedOn > (await orgToday(tx, actor.organizationId))) throw refusal('minutes_day');
      await tx.updateTable('minutes').set({ signed_on: b.signedOn, signer_chair: b.chairId, signer_second: b.secondId, original_place: b.originalPlace }).where('meeting_id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'minutes.signed', entityType: 'minutes', entityId: id, diff: { signedOn: [null, b.signedOn], printNo: [null, minutes.print_no] } });
      return sessionOf(tx, actor, id);
    });
    setETag(reply, s.version);
    return s;
  });

  app.post('/meetings/:id/minutes/files', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Scan der unterschriebenen Niederschrift ablegen', params: idParam, response: { 201: attachment } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params, org = { organization_id: actor.organizationId };
    const bytes = bytesOf(req.body), name = uploadName(req, undefined);
    const mime = String(req.headers['x-file-type'] ?? '');
    const dto = await db.transaction().execute(async (tx) => {
      const { minutes } = await lockSession(tx, actor, id, true);
      if (!minutes.signed_on) throw new Problem(409, 'not-signed', 'Diese Niederschrift ist noch nicht unterschrieben.', 'Vermerk zuerst, wer den Ausdruck unterschrieben hat.');
      if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(mime)) throw new Problem(415, 'scan-type', 'Ein Scan ist ein PDF oder ein Bild.');
      await assertCanAdd(tx, actor.organizationId, 'file', bytes.length);
      const sha256 = await putBlob(bytes);
      const f = await tx.insertInto('file').values({ ...org, sha256, size_bytes: bytes.length, mime_type: mime, name, purpose: 'record', uploaded_by: actor.userId }).returning(['id', 'name', 'mime_type', 'size_bytes']).executeTakeFirstOrThrow();
      const a = await tx.insertInto('attachment').values({ ...org, file_id: f.id, meeting_id: id, kind: 'signed_minutes' }).returning(['kind', 'employer_secret', 'for_guests', 'created_at']).executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'minutes.scan', entityType: 'minutes', entityId: id, diff: { sha256: [null, sha256] } });
      return attachmentDto({ ...f, ...a });
    });
    return reply.code(201).send(dto);
  });

  app.get('/meetings/:id/minutes/files/:fileId', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Scan der unterschriebenen Niederschrift abrufen', params: fileParam } }, async (req, reply) => {
    const actor = requireActor(req), { id, fileId } = req.params;
    const f = await db.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').select(['f.name', 'f.mime_type', 'f.sha256']).where('a.organization_id', '=', actor.organizationId).where('a.meeting_id', '=', id).where('a.kind', '=', 'signed_minutes').where('f.id', '=', fileId).executeTakeFirst();
    if (!f) throw notFound('Datei');
    if (!(await sessionOf(db, actor, id)).whole) throw casesClosed();
    return sendFile(reply, f, await getBlob(f.sha256), true);
  });

  app.post('/meetings/:id/minutes/notes', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Einwendung oder Nachtrag anhängen', params: idParam, body: minutesNoteInput, response: { 201: minutesNote } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params, b = req.body;
    const note = await db.transaction().execute(async (tx) => {
      const { meeting } = await lockSession(tx, actor, id, true);
      if (b.raisedOn < meeting.held_on || b.raisedOn > (await orgToday(tx, actor.organizationId))) throw new Problem(409, 'note-day', 'Der Tag liegt zwischen der Sitzung und heute.');
      const n = await tx.insertInto('minutes_note').values({ organization_id: actor.organizationId, meeting_id: id, kind: b.kind, raised_by: b.raisedBy, raised_on: b.raisedOn, text_encrypted: encrypt(b.text), created_by: actor.userId }).returning(['id', 'created_at']).executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'minutes.note', entityType: 'minutes', entityId: id, diff: { kind: [null, b.kind], raisedOn: [null, b.raisedOn] } });
      return { id: n.id, ...b, createdAt: n.created_at.toISOString() };
    });
    return reply.code(201).send(note);
  });
};
