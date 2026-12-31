import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { idParam } from '../../../shared/br/common.ts';
import { absence, absenceInput } from '../../../shared/br/council.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { notFound } from '../../http/problem.ts';
import { type Actor, requirePermission } from '../../policy.ts';

const tags = ['council'];

/** Known absences. Members enter their own; the handler refuses a foreign mandate without council:write. */
export const absenceRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const rows = (tx: Db, actor: Actor) => tx.selectFrom('absence as a').innerJoin('mandate as m', 'm.id', 'a.mandate_id').innerJoin('person as p', 'p.id', 'm.person_id').leftJoin('person_account as c', 'c.person_id', 'm.person_id')
    .select(['a.id', 'a.mandate_id as mandateId', 'a.starts_on as startsOn', 'a.ends_on as endsOn', 'a.reason', 'm.person_id as personId', sql<string>`concat_ws(' ', p.first_name, p.last_name)`.as('name'), sql<boolean>`coalesce(c.user_id = ${actor.userId}, false)`.as('own')])
    .where('a.organization_id', '=', actor.organizationId);
  /** The own mandates that are not over. */
  const own = (actor: Actor) => db.selectFrom('mandate as m').innerJoin('person_account as c', 'c.person_id', 'm.person_id').innerJoin('council_term as t', 't.id', 'm.term_id').select('m.id').where('c.user_id', '=', actor.userId)
    .where(sql<boolean>`br_today(m.organization_id) <= coalesce(m.ends_on, t.ended_on, 'infinity')`).orderBy(sql`not t.active`).orderBy(sql`array_position(array['member', 'substitute', 'sbv', 'jav', 'office'], m.kind)`).orderBy('m.starts_on').execute();

  app.get('/absences', { config: { right: 'council:read' }, schema: { tags, summary: 'Abwesenheiten ab heute', response: { 200: z.array(absence) } } }, async (req) => rows(db, requireActor(req))
    .where(sql<boolean>`a.ends_on >= br_today(a.organization_id) and a.starts_on <= coalesce(m.ends_on, 'infinity')`).orderBy('a.starts_on').orderBy('p.last_name').execute());

  app.post('/absences', { config: { right: 'council:write', own: 'mandate' }, schema: { tags, summary: 'Abwesenheit eintragen, die eigene oder als Vorsitz für andere; nie eine Krankheit', body: absenceInput, response: { 201: absence } } }, async (req, reply) => {
    const actor = requireActor(req), { startsOn, endsOn, reason } = req.body;
    const mine = await own(actor);
    const mandateId = req.body.mandateId ?? mine[0]?.id;
    if (!mine.some((m) => m.id === mandateId)) requirePermission(actor, 'council', 'write');
    const row = await db.transaction().execute(async (tx) => {
      const m = mandateId && (await tx.selectFrom('mandate').select(['id', 'person_id']).where('id', '=', mandateId).where('organization_id', '=', actor.organizationId).executeTakeFirst());
      if (!m) throw notFound('Mandat');
      const { id } = await tx.insertInto('absence').values({ organization_id: actor.organizationId, mandate_id: m.id, starts_on: startsOn, ends_on: endsOn, reason, created_by: actor.userId }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'absence.created', entityType: 'absence', entityId: id, personId: m.person_id, diff: { startsOn: [null, startsOn], endsOn: [null, endsOn] } });
      return rows(tx, actor).where('a.id', '=', id).executeTakeFirstOrThrow();
    });
    return reply.code(201).send(row);
  });

  app.delete('/absences/:id', { config: { right: 'council:write', own: 'mandate' }, schema: { tags, summary: 'Abwesenheit löschen', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const a = await rows(tx, actor).where('a.id', '=', req.params.id).executeTakeFirst();
      if (!a) throw notFound('Abwesenheit');
      if (!a.own) requirePermission(actor, 'council', 'write');
      await tx.deleteFrom('absence').where('id', '=', a.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'absence.deleted', entityType: 'absence', entityId: a.id, personId: a.personId, diff: { startsOn: [a.startsOn, null], endsOn: [a.endsOn, null] } });
    });
    return reply.code(204).send(null);
  });
};
