import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { idParam, page } from '../../../shared/br/common.ts';
import { checkList, meetingDetail, meetingInput, meetingPatch, meetingQuery, meetingRow } from '../../../shared/br/meetings.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { meetingChecks } from '../../br/checks.ts';
import { addItem, assertAhead, createMeeting, invitedOnly, invitedSeats, isDraft, itemsOf, lockMeeting, meetingDetail as detail, meetingsOf, rowDto, seatMembers } from '../../br/meetings.ts';
import { refusal } from '../../br/refusals.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { can } from '../../policy.ts';

const tags = ['meetings'];

/** Meetings. For stand-ins and guests the handler narrows every answer to the meetings they are invited to, until the end of their day. */
export const meetingRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/meetings', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Sitzungen mit Tag, Uhrzeit und Ort; ab einem Tag die nächste zuerst, sonst die letzte zuerst', querystring: meetingQuery, response: { 200: page(meetingRow) } } }, async (req) => {
    const actor = requireActor(req);
    const { from, to, cursor, limit } = req.query;
    const asc = !!from;
    let q = meetingsOf(db, actor.organizationId);
    if (from) q = q.where('held_on', '>=', from);
    if (to) q = q.where('held_on', '<=', to);
    if (invitedOnly(actor)) q = q.where('meeting.id', 'in', invitedSeats(db, actor).select('p.meeting_id'));
    if (cursor) {
      const after = z.tuple([z.iso.date(), z.iso.time(), z.uuid()]).safeParse(Buffer.from(cursor, 'base64url').toString().split('|'));
      if (!after.success) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'cursor', message: 'Bitte den Wert aus der letzten Antwort nehmen.' }] });
      const [d, t, i] = after.data;
      q = q.where(sql<boolean>`(held_on, starts_at, meeting.id) ${sql.raw(asc ? '>' : '<')} (${d}::date, ${t}::time, ${i}::uuid)`);
    }
    const dir = asc ? 'asc' : 'desc';
    const rows = await q.orderBy('held_on', dir).orderBy('starts_at', dir).orderBy('meeting.id', dir).limit(limit + 1).execute();
    const last = rows.length > limit ? rows[limit - 1]! : null;
    return { items: rows.slice(0, limit).map(rowDto), next: last && Buffer.from([last.held_on, last.starts_at, last.id].join('|')).toString('base64url') };
  });

  app.post('/meetings', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Sitzung anlegen; von einem Agenten als Entwurf', body: meetingInput, response: { 201: meetingDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { remoteAllowed, remoteUntil, copyOf, ...v } = req.body;
    if (remoteAllowed) await assertVideo(db, actor.organizationId);
    if (remoteAllowed && !remoteUntil) throw refusal('meeting_remote');
    const id = await db.transaction().execute(async (tx) => {
      const id = await createMeeting(tx, actor, { ...v, remoteUntil: remoteAllowed ? remoteUntil : null });
      if (copyOf) {
        if (!(await meetingsOf(tx, actor.organizationId).where('meeting.id', '=', copyOf).executeTakeFirst())) throw notFound('Sitzung');
        // Titles and goals only: a case and its wording belong to one meeting.
        for (const i of await itemsOf(tx, copyOf)) if (!i.case_id && !i.dropped_at && !isDraft(i)) await addItem(tx, actor, id, { title: i.title, goal: i.goal });
      }
      return id;
    });
    reply.status(201);
    const m = await detail(db, actor, id);
    setETag(reply, m.version);
    return m;
  });

  app.get('/meetings/:id', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Eine Sitzung mit neutraler Tagesordnung; für Agenten ohne Teilnehmende', params: idParam, response: { 200: meetingDetail } } }, async (req, reply) => {
    const m = await detail(db, requireActor(req), req.params.id);
    setETag(reply, m.version);
    return m;
  });

  app.patch('/meetings/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Sitzung ändern; nach der Einladung nur noch Mitteilung an den Arbeitgeber und Widersprüche (mit If-Match)', params: idParam, body: meetingPatch, response: { 200: meetingDetail } } }, async (req, reply) => {
    const actor = requireActor(req);
    const b = req.body;
    await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      assertIfMatch(req, versionOf(m.updated_at));
      const remote = b.remoteAllowed ?? m.remote_allowed;
      const after = {
        kind: b.kind ?? m.kind, held_on: b.heldOn ?? m.held_on, starts_at: b.startsAt ?? m.starts_at.slice(0, 5), place: b.place ?? m.place,
        remote_allowed: remote, remote_until: remote ? (b.remoteUntil === undefined ? m.remote_until : b.remoteUntil) : null,
      };
      const before = { ...m, starts_at: m.starts_at.slice(0, 5) };
      const fixed = diffOf(before, after);
      if (m.invited_at && Object.keys(fixed).length) throw refusal('meeting_invited');
      if (!m.remote_allowed && remote) await assertVideo(tx, actor.organizationId);
      const free = { employer_told_on: b.employerToldOn === undefined ? m.employer_told_on : b.employerToldOn, remote_objections: remote ? (b.remoteObjections ?? m.remote_objections) : 0 };
      if (!remote && b.remoteObjections) throw refusal('meeting_remote');
      await tx.updateTable('meeting').set({ ...after, ...free }).where('id', '=', m.id).execute();
      if (fixed.held_on) await seatMembers(tx, m.id);
      await audit(tx, actor.organizationId, actor, { action: 'meeting.updated', entityType: 'meeting', entityId: m.id, diff: { ...fixed, ...diffOf(before, free) } });
    });
    const m = await detail(db, actor, req.params.id);
    setETag(reply, m.version);
    return m;
  });

  app.delete('/meetings/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Sitzung löschen, solange niemand eingeladen ist', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      if (m.invited_at) throw refusal('meeting_invited');
      const items = await itemsOf(tx, m.id);
      if (items.some((i) => i.case_id) && !can(actor, 'cases', 'read')) throw new Problem(403, 'cases-only', 'Vorschlag und Unterlagen zu einem Personalfall ändert oder löscht nur, wer ihn lesen darf.');
      const papers = await dropPapers(tx, items.map((i) => i.id));
      await tx.deleteFrom('meeting').where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'meeting.deleted', entityType: 'meeting', entityId: m.id, diff: { heldOn: [m.held_on, null], ...(papers && { papers: [papers, 0] }) } });
    });
    return reply.status(204).send(null);
  });

  app.post('/meetings/:id/adopt', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Entwurf eines Agenten übernehmen', params: idParam, response: { 200: meetingDetail } } }, async (req) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      if (!isDraft(m)) return;
      await assertAhead(tx, m);
      await tx.updateTable('meeting').set({ adopted_at: new Date() }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'meeting.adopted', entityType: 'meeting', entityId: m.id });
    });
    return detail(db, actor, req.params.id);
  });

  app.get('/meetings/:id/checks', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Prüfliste der Ladung: was noch fehlt', params: idParam, response: { 200: checkList } } }, async (req) => {
    const actor = requireActor(req);
    const list = await meetingChecks(db, actor.organizationId, req.params.id, req.uiLang);
    // Who is affected by a personnel case is for those who may open it.
    return can(actor, 'cases', 'read') ? list : { ...list, gaps: list.gaps.map((g) => (g.key === 'affected_member' ? { ...g, participantId: undefined } : g)) };
  });
};

async function assertVideo(db: Db, organizationId: string) {
  const s = await db.selectFrom('council_settings').select('video_clause_on').where('organization_id', '=', organizationId).executeTakeFirst();
  if (!s?.video_clause_on) throw new Problem(409, 'video-clause-missing', 'Für Videositzungen fehlt die Regel in Eurer Geschäftsordnung.', 'Der Vorsitz trägt ihren Tag unter Einstellungen → Betriebsrat ein.');
}

/** Papers go with their item: the file rows take the attachments along. Answers how many went. */
export async function dropPapers(tx: Db, itemIds: string[]) {
  if (!itemIds.length) return 0;
  const r = await tx.deleteFrom('file').where('id', 'in', tx.selectFrom('attachment').select('file_id').where('item_id', 'in', itemIds)).executeTakeFirst();
  return Number(r.numDeletedRows);
}
