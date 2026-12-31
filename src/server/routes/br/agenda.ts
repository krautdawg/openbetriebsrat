import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type Attachment, attachment, fileParam, idParam } from '../../../shared/br/common.ts';
import { agendaItem, itemDetail, type ItemDetail, itemInput, itemPatch, orderInput, paperQuery } from '../../../shared/br/meetings.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { assertNotOwnCase, caseView } from '../../br/access.ts';
import { isAgent } from '../../br/gate.ts';
import { addItem, invitedOnly, invitedSeats, isDraft, type Item, itemDto, itemsOf, lockMeeting, openMeeting } from '../../br/meetings.ts';
import { refusal } from '../../br/refusals.ts';
import type { AttachmentTable } from '../../br/tables.ts';
import { decrypt, encrypt } from '../../crypto.ts';
import type { Db, FileTable } from '../../db.ts';
import { getBlob, putBlob } from '../../files/store.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { acceptRawBytes, bytesOf, sendFile, uploadName } from '../../http/upload.ts';
import { assertCanAdd } from '../../limits.ts';
import { type Actor, can } from '../../policy.ts';
import { dropPapers } from './meetings.ts';

const tags = ['meetings'];
type Paper = Selectable<AttachmentTable> & Pick<Selectable<FileTable>, 'name' | 'mime_type' | 'size_bytes' | 'sha256'>;
const paperDto = (p: Paper): Attachment => ({ id: p.file_id, kind: p.kind, fileName: p.name, mimeType: p.mime_type, sizeBytes: Number(p.size_bytes), employerSecret: p.employer_secret, forGuests: p.for_guests, createdAt: p.created_at.toISOString() });

/** Agenda items and their papers. */
export const agendaRoutes: FastifyPluginAsyncZod = async (app) => {
  acceptRawBytes(app);
  const { db } = app;

  const find = async (tx: Db, actor: Actor, id: string): Promise<Item> => {
    const i = await tx.selectFrom('agenda_item').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!i) throw notFound('Punkt');
    return i;
  };
  /** The item with its meeting held still; read again, so nobody changed it in between. */
  const locked = async (tx: Db, actor: Actor, id: string) => {
    await lockMeeting(tx, actor.organizationId, (await find(tx, actor, id)).meeting_id);
    return find(tx, actor, id);
  };

  /**
   * An item as the actor may see it: proposal and papers of a personnel case only for people with the right to it and its
   * stand-in, and the look is written down (caseView). Guests get no proposal and only the papers marked for them.
   */
  async function inside(actor: Actor, id: string, part: 'case' | 'file') {
    const item = await find(db, actor, id);
    const { onlyItems } = await openMeeting(db, actor, item.meeting_id).catch(() => { throw notFound('Punkt'); });
    if ((onlyItems && !onlyItems.includes(id)) || (invitedOnly(actor) && isDraft(item))) throw notFound('Punkt');
    // Only a seat for this item, or for the whole meeting: a guest may also stand in for one other item.
    const standIn = invitedOnly(actor) && !!(await invitedSeats(db, actor).select('p.id').where('p.meeting_id', '=', item.meeting_id).where('p.role', '=', 'stand_in').where((eb) => eb.or([eb('p.only_item_id', 'is', null), eb('p.only_item_id', '=', id)])).executeTakeFirst());
    let full = can(actor, 'meetings', 'read') || standIn;
    if (item.case_id && full) {
      full = can(actor, 'cases', 'read') || standIn;
      if (full) await caseView(db, actor, item.case_id, part);
    }
    const papers = await db.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').selectAll('a').select(['f.name', 'f.mime_type', 'f.size_bytes', 'f.sha256']).where('a.item_id', '=', id).orderBy('a.created_at').execute();
    return { item, full, papers: full ? papers : papers.filter((p) => p.for_guests) };
  }
  async function detail(actor: Actor, id: string): Promise<ItemDetail> {
    const { item, full, papers } = await inside(actor, id, 'case');
    return { ...itemDto(item), meetingId: item.meeting_id, proposal: full && item.proposal_encrypted ? decrypt(item.proposal_encrypted) : null, papers: papers.map(paperDto), caseId: full ? item.case_id : null };
  }
  /** Whoever may not read the case must not overwrite what it holds without seeing it. */
  const assertCaseOpen = (actor: Actor, item: Item) => {
    if (item.case_id && !can(actor, 'cases', 'read')) throw new Problem(403, 'cases-only', 'Vorschlag und Unterlagen zu einem Personalfall ändert oder löscht nur, wer ihn lesen darf.');
  };

  app.post('/meetings/:id/items', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Punkt auf die Tagesordnung setzen; von einem Agenten nur Titel und Ziel, als Entwurf', params: idParam, body: itemInput, response: { 201: agendaItem } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { title, goal, majority, proposal, javVotes } = req.body;
    if (isAgent(actor) && [majority, proposal, javVotes].some((v) => v != null)) throw new Problem(422, 'agent-fields', 'Ein Agent schlägt nur Titel und Ziel vor.');
    const item = await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      return addItem(tx, actor, m.id, { title, goal, majority, jav_votes: javVotes, proposal_encrypted: proposal ? encrypt(proposal) : null });
    });
    reply.status(201);
    return itemDto(item);
  });

  app.put('/meetings/:id/order', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Reihenfolge der Punkte (mit If-Match der Sitzung)', params: idParam, body: orderInput, response: { 200: z.array(agendaItem) } } }, async (req) => {
    const actor = requireActor(req);
    const { itemIds } = req.body;
    return db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      assertIfMatch(req, versionOf(m.updated_at));
      const items = await itemsOf(tx, m.id);
      if (items.length !== itemIds.length || items.some((i) => !itemIds.includes(i.id))) throw new Problem(409, 'agenda-changed', 'Die Tagesordnung hat sich inzwischen geändert.', 'Lade neu und ordne die Punkte noch einmal.');
      const moved = items.map((i) => ({ ...i, to: itemIds.indexOf(i.id) + 1 })).filter((i) => i.to !== i.position);
      if (moved.some((i) => i.announced_at)) throw refusal('agenda_frozen');
      for (const i of moved) await tx.updateTable('agenda_item').set({ position: i.to }).where('id', '=', i.id).execute();
      // Gives the meeting a new version, so a second order made from the old page is refused.
      await tx.updateTable('meeting').set({ updated_at: new Date() }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'meeting.ordered', entityType: 'meeting', entityId: m.id });
      return (await itemsOf(tx, m.id)).map(itemDto);
    });
  });

  app.get('/agenda-items/:id', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Ein Punkt mit Vorschlag und Unterlagen', params: idParam, response: { 200: itemDetail } } }, async (req, reply) => {
    const i = await detail(requireActor(req), req.params.id);
    setETag(reply, i.version);
    return i;
  });

  app.patch('/agenda-items/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Punkt ändern; Titel und Ziel nur vor der Einladung (mit If-Match)', params: idParam, body: itemPatch, response: { 200: itemDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { proposal, javVotes, ...b } = req.body;
    await db.transaction().execute(async (tx) => {
      const i = await locked(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(i.updated_at));
      const fixed = diffOf(i, { ...b, jav_votes: javVotes }, new Set(['title']));
      if (i.announced_at && Object.keys(fixed).length) throw refusal('agenda_frozen');
      if (proposal !== undefined) assertCaseOpen(actor, i);
      await tx.updateTable('agenda_item').set({ ...b, jav_votes: javVotes, ...(proposal !== undefined && { proposal_encrypted: proposal && encrypt(proposal) }), updated_at: new Date() }).where('id', '=', i.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.updated', entityType: 'agenda_item', entityId: i.id, diff: { ...fixed, ...(proposal !== undefined && { proposal: ['•••', '•••'] }) } });
    });
    const i = await detail(actor, req.params.id);
    setETag(reply, i.version);
    return i;
  });

  app.delete('/agenda-items/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Punkt löschen, solange er nicht angekündigt ist', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const i = await locked(tx, actor, req.params.id);
      assertCaseOpen(actor, i);
      if (i.case_id) await assertNotOwnCase(tx, actor, i.case_id);
      if (i.announced_at) throw refusal('agenda_frozen');
      if (await tx.selectFrom('participant').select('id').where('only_item_id', '=', i.id).executeTakeFirst()) throw new Problem(409, 'item-has-stand-in', 'Für diesen Punkt ist schon ein Ersatzmitglied eingetragen.');
      const papers = await dropPapers(tx, [i.id]);
      await tx.deleteFrom('agenda_item').where('id', '=', i.id).execute();
      await tx.updateTable('agenda_item').set({ position: sql<number>`position - 1` }).where('meeting_id', '=', i.meeting_id).where('position', '>', i.position).where('announced_at', 'is', null).execute();
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.deleted', entityType: 'agenda_item', entityId: i.id, diff: { goal: [i.goal, null], ...(papers && { papers: [papers, 0] }) } });
    });
    return reply.status(204).send(null);
  });

  app.post('/agenda-items/:id/adopt', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Entwurf eines Agenten übernehmen', params: idParam, response: { 200: agendaItem } } }, async (req) => {
    const actor = requireActor(req);
    return db.transaction().execute(async (tx) => {
      const i = await locked(tx, actor, req.params.id);
      if (!isDraft(i)) return itemDto(i);
      const after = await tx.updateTable('agenda_item').set({ adopted_at: new Date() }).where('id', '=', i.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.adopted', entityType: 'agenda_item', entityId: i.id });
      return itemDto(after);
    });
  });

  app.post('/agenda-items/:id/files', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Unterlage zu einem Punkt ablegen', params: idParam, querystring: paperQuery, consumes: ['application/octet-stream'], response: { 201: attachment } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { forGuests, employerSecret } = req.query;
    if (forGuests && employerSecret) throw refusal('attachment_guests');
    assertCaseOpen(actor, await find(db, actor, req.params.id));
    const name = uploadName(req, undefined), bytes = bytesOf(req.body);
    const mime = String(req.headers['x-file-type'] ?? '').replace(/[^\w.+/-]/g, '').slice(0, 100) || 'application/octet-stream';
    const paper = await db.transaction().execute(async (tx) => {
      const i = await locked(tx, actor, req.params.id);
      await assertCanAdd(tx, actor.organizationId, 'file', bytes.length);
      const sha256 = await putBlob(bytes);
      const f = await tx.insertInto('file').values({ organization_id: actor.organizationId, sha256, size_bytes: bytes.length, mime_type: mime, name, purpose: 'record', uploaded_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      const a = await tx.insertInto('attachment').values({ file_id: f.id, organization_id: actor.organizationId, item_id: i.id, kind: 'paper', employer_secret: employerSecret, for_guests: forGuests }).returningAll().executeTakeFirstOrThrow();
      // The name stays out of the log: "Kündigung-Muster.pdf" is a name of an employee.
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.file_added', entityType: 'agenda_item', entityId: i.id, diff: { forGuests: [null, forGuests], employerSecret: [null, employerSecret] } });
      return { ...a, name: f.name, mime_type: f.mime_type, size_bytes: f.size_bytes, sha256 };
    });
    reply.status(201);
    return paperDto(paper);
  });

  app.get('/agenda-items/:id/files/:fileId', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Unterlage abrufen; Gäste nur, was für sie freigegeben ist', params: fileParam } }, async (req, reply) => {
    const { papers } = await inside(requireActor(req), req.params.id, 'file');
    const p = papers.find((x) => x.file_id === req.params.fileId);
    if (!p) throw notFound('Datei');
    return sendFile(reply, p, await getBlob(p.sha256), true);
  });
};
