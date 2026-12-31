import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { idParam } from '../../../shared/br/common.ts';
import { admissionInput, attendanceInput, itemAbsencesInput, itemResultInput, session, sessionInput } from '../../../shared/br/session.ts';
import { formatDate } from '../../../shared/dates.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { markAffected } from '../../br/meetings.ts';
import { assertNotOwnCase } from '../../br/access.ts';
import { casesClosed, lockSession, mayRead, sessionOf } from '../../br/minutes.ts';
import { refusal } from '../../br/refusals.ts';
import { encrypt } from '../../crypto.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['meetings'];

/** The meeting itself: opened on its day, attendance, items. Votes are in resolutions.ts, the paper in minutes.ts. */
export const sessionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** An item of an open session, held together with its meeting. */
  async function lockItem(tx: Db, actor: Actor, id: string) {
    const found = await tx.selectFrom('agenda_item').select('meeting_id').where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!found) throw notFound('Tagesordnungspunkt');
    await lockSession(tx, actor, found.meeting_id);
    return tx.selectFrom('agenda_item').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow();
  }
  /** Everybody named sits in this meeting. */
  async function assertSeats(tx: Db, meetingId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await tx.selectFrom('participant').select(['id', 'role', 'present', 'mode']).where('meeting_id', '=', meetingId).where('id', 'in', ids).execute();
    if (rows.length !== ids.length) throw notFound('Person');
    return rows;
  }

  app.post('/meetings/:id/session', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Sitzung eröffnen, ab ihrem Tag', params: idParam, body: sessionInput, response: { 201: session } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params;
    const s = await db.transaction().execute(async (tx) => {
      const m = await tx.selectFrom('meeting').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
      if (!m) throw notFound('Sitzung');
      if (m.cancelled_at || (await tx.selectFrom('minutes').select('meeting_id').where('meeting_id', '=', id).executeTakeFirst())) throw refusal('meeting_over');
      if (m.held_on > (await orgToday(tx, actor.organizationId))) throw new Problem(409, 'meeting-later', `Diese Sitzung ist erst am ${formatDate(m.held_on)}.`, 'Eröffnen kannst Du sie an ihrem Tag.');
      if (!m.invited_at) throw new Problem(409, 'meeting-not-invited', 'Zu dieser Sitzung ist noch nicht eingeladen.', 'Beschlüsse brauchen eine Einladung an alle Mitglieder mit der Tagesordnung.');
      const { ended_on } = await tx.selectFrom('council_term').select('ended_on').where('id', '=', m.term_id).executeTakeFirstOrThrow();
      if (ended_on && m.held_on > ended_on) throw new Problem(409, 'term-over', `Die Amtszeit dieses Betriebsrats endete am ${formatDate(ended_on)}.`, 'Sag die Sitzung ab. Der neue Betriebsrat lädt selbst ein.');
      // Who leads until somebody says otherwise: the chair, or the deputy if the chair has sent word.
      const leader = await tx.selectFrom('council_office as o').innerJoin('participant as p', 'p.mandate_id', 'o.mandate_id').select('o.mandate_id').where('p.meeting_id', '=', id).where('p.role', '=', 'member')
        .where(sql<boolean>`p.reply is distinct from 'no'`).where(sql<boolean>`${m.held_on}::date <@ daterange(o.starts_on, o.ends_on, '[]')`).orderBy('o.office').executeTakeFirst();
      await tx.insertInto('minutes').values({ meeting_id: id, organization_id: actor.organizationId, begun_at: req.body.begunAt ?? null, leader_mandate_id: leader?.mandate_id ?? null }).execute();
      await markAffected(tx, id);
      await audit(tx, actor.organizationId, actor, { action: 'minutes.opened', entityType: 'minutes', entityId: id, diff: { begunAt: [null, req.body.begunAt ?? null] } });
      return sessionOf(tx, actor, id);
    });
    setETag(reply, s.version);
    return reply.code(201).send(s);
  });

  app.put('/meetings/:id/attendance', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Anwesenheit für alle auf einmal (mit If-Match)', params: idParam, body: attendanceInput, response: { 200: session } } }, async (req, reply) => {
    const actor = requireActor(req), { id } = req.params;
    const s = await db.transaction().execute(async (tx) => {
      const { meeting, minutes } = await lockSession(tx, actor, id);
      assertIfMatch(req, versionOf(minutes.updated_at));
      const before = await assertSeats(tx, id, req.body.map((b) => b.participantId));
      const items = await tx.selectFrom('agenda_item').select(['id', 'position']).where('meeting_id', '=', id).execute();
      const voted = !!(await tx.selectFrom('resolution').select('id').where('meeting_id', '=', id).limit(1).executeTakeFirst());
      const position = (itemId: string | null | undefined) => {
        if (!itemId) return null;
        const i = items.find((x) => x.id === itemId);
        if (!i) throw notFound('Tagesordnungspunkt');
        return i.position;
      };
      const rows = req.body.map((b) => {
        const was = before.find((p) => p.id === b.participantId)!, spans = b.fromItemId !== undefined || b.untilItemId !== undefined;
        if (voted && was.role !== 'guest' && !spans && b.present !== (was.present ?? false)) throw new Problem(409, 'since-when', 'Es gibt schon Abstimmungen.', 'Trag ein, ab welchem oder bis zu welchem Punkt die Person da war, sonst zählen alte Abstimmungen neu.');
        // § 30 (2): video only where the meeting was planned with it.
        if (b.present && b.mode === 'remote' && was.mode !== 'remote' && !meeting.remote_allowed) throw new Problem(409, 'remote-not-planned', 'Diese Sitzung ist ohne Teilnahme per Video geplant.');
        return { id: b.participantId, present: b.present, mode: b.present ? (b.mode ?? null) : null, spans, gone: spans ? b.present && !!b.untilItemId : null, first: b.present ? position(b.fromItemId) : null, last: b.present ? position(b.untilItemId) : null };
      });
      if (rows.some((r) => r.first !== null && r.last !== null && r.first > r.last)) throw new Problem(422, 'leaves-before-arrival', 'Die Person geht, bevor sie kommt.');
      // One statement, because the votes are counted again at its end: step by step, half of a swap would refuse the other half.
      await sql`
        with v as (select * from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as v(id uuid, present boolean, mode text, spans boolean, gone boolean, first integer, last integer)),
          p as (update participant p set present = v.present, mode = v.mode, gone = coalesce(v.gone, v.present and p.gone) from v where p.id = v.id and (p.present, p.mode, p.gone) is distinct from (v.present, v.mode, coalesce(v.gone, v.present and p.gone))),
          want as (select v.id, i.id as item_id, case when i.position < v.first then 'late' when i.position > v.last then 'left' end as reason from v join agenda_item i on i.meeting_id = ${id} where v.spans),
          gone as (delete from item_absence a using want w where a.participant_id = w.id and a.item_id = w.item_id and w.reason is null and a.reason <> 'affected')
        insert into item_absence (item_id, participant_id, meeting_id, organization_id, reason) select item_id, id, ${id}, ${actor.organizationId}, reason from want where reason is not null
          on conflict (item_id, participant_id) do update set reason = excluded.reason where item_absence.reason not in ('affected', excluded.reason)`.execute(tx);
      await tx.updateTable('minutes').set({ organization_id: actor.organizationId }).where('meeting_id', '=', id).execute(); // a new version
      await audit(tx, actor.organizationId, actor, { action: 'minutes.attendance', entityType: 'minutes', entityId: id, diff: { present: [before.filter((p) => p.present).length, rows.filter((r) => r.present).length] } });
      return sessionOf(tx, actor, id);
    });
    setETag(reply, s.version);
    return s;
  });

  app.put('/agenda-items/:id/absences', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Wer bei diesem Punkt fehlt: später gekommen, gegangen, selbst betroffen (mit If-Match)', params: idParam, body: itemAbsencesInput, response: { 200: session } } }, async (req) => {
    const actor = requireActor(req), { id } = req.params;
    return db.transaction().execute(async (tx) => {
      const i = await lockItem(tx, actor, id);
      assertIfMatch(req, versionOf(i.updated_at));
      if (!mayRead(actor, i)) throw casesClosed();
      const { absences, note } = req.body;
      await assertSeats(tx, i.meeting_id, absences.map((b) => b.participantId));
      const named = (await sql<{ id: string; own_case: boolean; present: boolean | null; name: string }>`
        select b.participant_id as id, b.own_case, p.present, concat_ws(' ', q.first_name, q.last_name) as name from br_affected b
          join participant p on p.id = b.participant_id join mandate d on d.id = p.mandate_id join person q on q.id = d.person_id where b.item_id = ${id}`.execute(tx)).rows.filter((p) => !absences.some((a) => a.participantId === p.id));
      // The person of the case never votes on it, whatever the note says; the database refuses it too.
      const self = named.find((p) => p.own_case && p.present);
      if (self) throw new Problem(409, 'voter-own-case', `Dieser Vorgang betrifft ${self.name} selbst.`, `${self.name} berät und stimmt dabei nicht mit; an dieser Stelle kommt das Ersatzmitglied (§ 25 Abs. 1 BetrVG).`);
      const affected = named.filter((p) => !p.own_case);
      if (!note && !i.affected_note_encrypted && affected.some((p) => p.present)) throw refusal('voter_affected');
      // First, because the change of the list counts the votes again. The reason goes once nobody the case names takes part any more. Also gives the item a new version.
      await tx.updateTable('agenda_item').set({ organization_id: actor.organizationId, affected_note_encrypted: affected.length ? (note ? encrypt(note) : i.affected_note_encrypted) : null }).where('id', '=', id).execute();
      await sql`
        with v as (select * from jsonb_to_recordset(${JSON.stringify(absences)}::jsonb) as v("participantId" uuid, reason text)),
          gone as (delete from item_absence a where a.item_id = ${id} and a.participant_id not in (select "participantId" from v))
        insert into item_absence (item_id, participant_id, meeting_id, organization_id, reason) select ${id}, "participantId", ${i.meeting_id}, ${actor.organizationId}, reason from v
          on conflict (item_id, participant_id) do update set reason = excluded.reason where item_absence.reason <> excluded.reason`.execute(tx);
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.absences', entityType: 'agenda_item', entityId: id, diff: { absent: [null, absences.length], ...(affected.length && { affectedTakesPart: [null, true] }) } });
      return sessionOf(tx, actor, i.meeting_id);
    });
  });

  app.put('/agenda-items/:id/admission', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Abstimmung, ob ein nicht angekündigter Punkt behandelt wird (mit If-Match)', params: idParam, body: admissionInput, response: { 200: session } } }, async (req) => {
    const actor = requireActor(req), { id } = req.params;
    return db.transaction().execute(async (tx) => {
      const i = await lockItem(tx, actor, id);
      assertIfMatch(req, versionOf(i.updated_at));
      const { invited_at } = await tx.selectFrom('meeting').select('invited_at').where('id', '=', i.meeting_id).executeTakeFirstOrThrow();
      // Announced with the first invitation: there is nothing to admit. One with a vote the database refuses (item_voted).
      if (i.announced_at && invited_at && i.announced_at <= invited_at) throw refusal('agenda_admitted');
      await tx.updateTable('agenda_item').set({ admit_yes: req.body.yes, admit_present: req.body.present }).where('id', '=', id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'agenda_item.admission', entityType: 'agenda_item', entityId: id, diff: { yes: [i.admit_yes, req.body.yes], present: [i.admit_present, req.body.present] } });
      return sessionOf(tx, actor, i.meeting_id);
    });
  });

  app.put('/agenda-items/:id/result', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Text zum Punkt für die Niederschrift, oder abgesetzt (mit If-Match)', params: idParam, body: itemResultInput, response: { 200: session } } }, async (req) => {
    const actor = requireActor(req), { id } = req.params, b = req.body;
    return db.transaction().execute(async (tx) => {
      const i = await lockItem(tx, actor, id);
      assertIfMatch(req, versionOf(i.updated_at));
      if (!mayRead(actor, i)) throw casesClosed();
      if (i.case_id) await assertNotOwnCase(tx, actor, i.case_id);
      const set = { ...(b.text !== undefined && { result_encrypted: b.text && encrypt(b.text) }), ...(b.dropped !== undefined && b.dropped !== !!i.dropped_at && { dropped_at: b.dropped ? new Date() : null }) };
      if (Object.keys(set).length) {
        await tx.updateTable('agenda_item').set(set).where('id', '=', id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'agenda_item.result', entityType: 'agenda_item', entityId: id, diff: { ...(b.text !== undefined && { text: ['•••', '•••'] }), ...('dropped_at' in set && { dropped: [!b.dropped, b.dropped] }) } });
      }
      return sessionOf(tx, actor, i.meeting_id);
    });
  });
};
