import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { idParam, numberText, page } from '../../../shared/br/common.ts';
import { type Resolution, resolution, resolutionInput, resolutionPatch, resolutionQuery, suspensionInput } from '../../../shared/br/session.ts';
import { formatDate } from '../../../shared/dates.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { assertNotOwnCase, councilPlace } from '../../br/access.ts';
import { endsWithinRest, periodsFor } from '../../br/cases.ts';
import { casesClosed, lockSession, mayRead, resolutionFor, resolutionsOf } from '../../br/minutes.ts';
import { refusal } from '../../br/refusals.ts';
import { decrypt, encrypt } from '../../crypto.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { type Actor, can } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['meetings'];
/** Day, running number and id of the last row of a page. */
const CURSOR = /^(\d{4}-\d{2}-\d{2})_(\d{1,9})_([0-9a-f-]{36})$/;

/** Votes and the list of resolutions. The result is computed by the database and never sent in. */
export const resolutionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const one = async (tx: Db, actor: Actor, id: string) => resolutionFor(actor, (await resolutionsOf(tx, actor.organizationId, [id]))[0]!);
  /** A resolution held together with its meeting. */
  async function lockResolution(tx: Db, actor: Actor, id: string, afterSigning = false) {
    const found = await tx.selectFrom('resolution').select('meeting_id').where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!found) throw notFound('Beschluss');
    const { meeting } = await lockSession(tx, actor, found.meeting_id, afterSigning);
    return { r: await tx.selectFrom('resolution').selectAll().where('id', '=', id).forUpdate().executeTakeFirstOrThrow(), meeting };
  }

  const casePeriodEnds = async (tx: Db, organizationId: string, caseId: string | null, restsUntil: string) => {
    if (!caseId) return false;
    const c = await tx.selectFrom('council_case').selectAll().where('id', '=', caseId).executeTakeFirstOrThrow();
    const replies = await tx.selectFrom('case_reply').selectAll().where('case_id', '=', caseId).execute();
    return endsWithinRest(periodsFor(c, replies, await councilPlace(tx, organizationId), await orgToday(tx, organizationId)), restsUntil);
  };

  app.post('/agenda-items/:id/resolutions', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Abstimmung eintragen; das Ergebnis rechnet die Datenbank', params: idParam, body: resolutionInput, response: { 201: resolution } } }, async (req, reply) => {
    const actor = requireActor(req), b = req.body, org = actor.organizationId;
    const r = await db.transaction().execute(async (tx) => {
      const item = await tx.selectFrom('agenda_item').select(['id', 'meeting_id', 'case_id']).where('id', '=', req.params.id).where('organization_id', '=', org).executeTakeFirst();
      if (!item) throw notFound('Tagesordnungspunkt');
      if (!mayRead(actor, item)) throw casesClosed();
      if (item.case_id) await assertNotOwnCase(tx, actor, item.case_id);
      const { meeting } = await lockSession(tx, actor, item.meeting_id);
      let early = false;
      if (b.confirmsId) {
        const [old] = await resolutionsOf(tx, org, [b.confirmsId]);
        if (!old) throw notFound('Beschluss');
        if (!old.suspension) throw refusal('confirms_nothing');
        if (old.case_id !== item.case_id) throw new Problem(409, 'confirms-other-matter', 'Der ausgesetzte Beschluss gehört zu einer anderen Sache.');
        // § 35 (2): once the week is over, or earlier if the period of the request would end first or the body that asked for the week agrees.
        const { on, restsUntil } = old.suspension;
        early = meeting.held_on <= restsUntil;
        if (meeting.held_on < on || (early && !b.bodyAgrees && !(await casePeriodEnds(tx, org, item.case_id, restsUntil)))) {
          throw new Problem(409, 'still-resting', `Der Beschluss ruht bis zum ${formatDate(restsUntil)}.`, 'Früher stimmt Ihr nur neu ab, wenn die Frist der Anfrage vorher endet oder die Vertretung, die die Aussetzung beantragt hat, einverstanden ist.');
        }
      }
      const year = Number(meeting.held_on.slice(0, 4));
      const { rows: [n] } = await sql<{ no: number }>`select br_next_number(${org}::uuid, 'resolution', ${year}::integer) as no`.execute(tx);
      const row = await tx.insertInto('resolution').values({
        organization_id: org, meeting_id: item.meeting_id, item_id: item.id, resolution_year: year, resolution_no: n!.no, wording_encrypted: encrypt(b.wording), votes_yes: b.yes, votes_no: b.no, votes_abstained: b.abstained,
        ...(b.jav && { jav_present: b.jav.present, jav_yes: b.jav.yes, jav_no: b.jav.no, jav_abstained: b.jav.abstained }), confirms_id: b.confirmsId ?? null, rest_agreed: early && !!b.bodyAgrees, created_by: actor.userId,
      }).returning(['id', 'adopted']).executeTakeFirstOrThrow();
      await audit(tx, org, actor, { action: 'resolution.created', entityType: 'resolution', entityId: row.id, diff: { number: [null, numberText(year, n!.no)], votes: [null, `${b.yes}:${b.no}:${b.abstained}`], adopted: [null, row.adopted] } });
      return one(tx, actor, row.id);
    });
    setETag(reply, r.version!);
    return reply.code(201).send(r);
  });

  app.patch('/resolutions/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Wortlaut oder Stimmen vor der Unterschrift berichtigen (mit If-Match)', params: idParam, body: resolutionPatch, response: { 200: resolution } } }, async (req, reply) => {
    const actor = requireActor(req), b = req.body;
    const r = await db.transaction().execute(async (tx) => {
      const { r: before } = await lockResolution(tx, actor, req.params.id);
      const item = await tx.selectFrom('agenda_item').select('case_id').where('id', '=', before.item_id).executeTakeFirstOrThrow();
      if (!mayRead(actor, item)) throw casesClosed();
      if (item.case_id) await assertNotOwnCase(tx, actor, item.case_id);
      assertIfMatch(req, versionOf(before.updated_at));
      const votes = Object.fromEntries(Object.entries({ votes_yes: b.yes, votes_no: b.no, votes_abstained: b.abstained, jav_present: b.jav?.present, jav_yes: b.jav?.yes, jav_no: b.jav?.no, jav_abstained: b.jav?.abstained }).filter(([, v]) => v !== undefined));
      const wording = b.wording !== undefined && b.wording !== decrypt(before.wording_encrypted);
      const diff = { ...diffOf<Record<string, unknown>>(before, votes), ...(wording && { wording: ['•••', '•••'] }) };
      if (Object.keys(diff).length) {
        const after = await tx.updateTable('resolution').set({ ...votes, ...(wording && { wording_encrypted: encrypt(b.wording!) }) }).where('id', '=', before.id).returning('adopted').executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'resolution.updated', entityType: 'resolution', entityId: before.id, diff: { ...diff, ...diffOf({ adopted: before.adopted }, after) } });
      }
      return one(tx, actor, before.id);
    });
    setETag(reply, r.version!);
    return r;
  });

  app.put('/resolutions/:id/suspension', { config: { right: 'council:write' }, schema: { tags, summary: 'Aussetzung nach § 35 BetrVG eintragen (Vorsitz, mit If-Match)', params: idParam, body: suspensionInput, response: { 200: resolution } } }, async (req, reply) => {
    const actor = requireActor(req), { by, on } = req.body;
    const r = await db.transaction().execute(async (tx) => {
      // Possible after signing too: the paper stays, the note about the week is added.
      const { r: before } = await lockResolution(tx, actor, req.params.id, true);
      assertIfMatch(req, versionOf(before.updated_at));
      if (before.suspended_on) throw refusal('resolution_suspended');
      // A resolution that has been carried out cannot be taken back by a suspension.
      const arrived = await tx.selectFrom('case_reply').select('delivered_on').where('resolution_id', '=', before.id).where('delivered_on', 'is not', null).where('voided_at', 'is', null).where('kind', 'not in', ['ask_documents', 'dispute_urgency']).orderBy('delivered_on').executeTakeFirst();
      if (arrived) throw new Problem(409, 'answer-arrived', `Die Antwort aus diesem Beschluss ist am ${formatDate(arrived.delivered_on!)} beim Arbeitgeber angekommen.`, 'Eine Aussetzung ändert daran nichts mehr.');
      if (on > (await orgToday(tx, actor.organizationId))) throw new Problem(422, 'suspended-in-future', 'Der Tag des Antrags liegt in der Zukunft.');
      await tx.updateTable('resolution').set({ suspended_by: by, suspended_on: on }).where('id', '=', before.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'resolution.suspended', entityType: 'resolution', entityId: before.id, diff: { suspendedBy: [null, by], suspendedOn: [null, on] } });
      return one(tx, actor, before.id);
    });
    setETag(reply, r.version!);
    return r;
  });

  app.get('/resolutions', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Beschlüsse, eigene und übernommene', querystring: resolutionQuery, response: { 200: page(resolution) } } }, async (req) => {
    const actor = requireActor(req), org = actor.organizationId, q = req.query;
    const after = q.cursor === undefined ? null : CURSOR.exec(q.cursor);
    if (q.cursor !== undefined && !after) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'cursor', message: 'Diese Seite gibt es nicht mehr. Lade die Liste neu.' }] });
    // Nobody checked whether a taken-over text names an employee, so only readers of cases get those rows.
    const taken = can(actor, 'cases', 'read');
    const { rows } = await sql<{ id: string; imported: boolean; day: string; seq: number }>`
      select id, imported, day::text as day, seq from (
        select r.id, false as imported, m.held_on as day, r.resolution_no as seq, r.resolution_year::integer as year, i.title as topic, r.resolution_year || '/' || lpad(r.resolution_no::text, 3, '0') as number
          from resolution r join meeting m on m.id = r.meeting_id join agenda_item i on i.id = r.item_id where r.organization_id = ${org}
        union all
        select id, true, coalesce(held_on, date '0001-01-01'), 0, extract(year from held_on)::integer, coalesce(topic, ''), coalesce(number, '') from old_resolution where organization_id = ${org} and ${taken}) x
      where (${q.year ?? null}::integer is null or year = ${q.year ?? null}::integer)
        and (${q.topic ?? ''} = '' or strpos(lower(topic || ' ' || number), lower(${q.topic ?? ''})) > 0)
        and (${after?.[1] ?? null}::date is null or (day, seq, id) < (${after?.[1] ?? null}::date, ${after?.[2] ?? null}::integer, ${after?.[3] ?? null}::uuid))
      order by day desc, seq desc, id desc limit ${q.limit + 1}`.execute(db);
    const shown = rows.slice(0, q.limit), last = shown.at(-1);
    const own = new Map((await resolutionsOf(db, org, shown.filter((r) => !r.imported).map((r) => r.id))).map((r) => [r.id, resolutionFor(actor, r)]));
    const ids = shown.filter((r) => r.imported).map((r) => r.id);
    const old = new Map((ids.length ? await db.selectFrom('old_resolution').selectAll().where('id', 'in', ids).execute() : []).map((r): [string, Resolution] => [r.id, {
      id: r.id, number: r.number ?? '', itemId: null, meetingId: null, heldOn: r.held_on, topic: r.topic ?? '', wording: decrypt(r.wording_encrypted), yes: null, no: null, abstained: null, jav: null,
      present: null, base: null, majority: null, adopted: null, votesText: r.votes_text, resultText: r.result_text, imported: true, suspension: null, confirmsId: null, bodyAgreed: false, replacedById: null, version: null,
    }]));
    return { items: shown.map((r) => (r.imported ? old : own).get(r.id)!), next: rows.length > q.limit && last ? `${last.day}_${last.seq}_${last.id}` : null };
  });
};
