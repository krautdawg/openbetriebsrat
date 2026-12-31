import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { idParam, type MandateKind } from '../../../shared/br/common.ts';
import { activateInput, type ACCOUNT_STATES, councilPage, type CouncilPage, mandate, type Mandate, mandateEnd, mandateInput, mandateMoveUp, mandatePatch, office, officeInput, standInProposal, term, type Term, termInput, termPatch } from '../../../shared/br/council.ts';
import { addDays } from '../../../shared/dates.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { activeTerm, assertChairLeft, lockCouncil } from '../../br/council.ts';
import { findOrCreatePerson } from '../../br/people.ts';
import { refusal } from '../../br/refusals.ts';
import { proposeStandIn } from '../../br/standIn.ts';
import type { CouncilTermTable, MandateTable } from '../../br/tables.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['council'];
type TermRow = Selectable<CouncilTermTable>;

const termDto = (t: TermRow): Term => ({
  id: t.id, seats: t.seats, reducedTo: t.reduced_to, reducedReason: t.reduced_reason, election: t.election, minorityGender: t.minority_gender, minorityMin: t.minority_min,
  startsOn: t.starts_on, regularEndOn: t.regular_end_on, endedOn: t.ended_on, active: t.active, version: versionOf(t.updated_at),
});

/** Mandates with the office held today and the state of the account, members first. */
async function mandates(db: Db, where: { termId: string } | { id: string }): Promise<Mandate[]> {
  const rows = await db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').leftJoin('person_account as a', 'a.person_id', 'm.person_id').leftJoin('app_user as u', 'u.id', 'a.user_id')
    .leftJoin('council_office as o', (j) => j.onRef('o.mandate_id', '=', 'm.id').on(sql<boolean>`br_today(o.organization_id) <@ daterange(o.starts_on, o.ends_on, '[]')`))
    .selectAll('m').select(['o.office', sql<string>`concat_ws(' ', p.first_name, p.last_name)`.as('name'),
      sql<(typeof ACCOUNT_STATES)[number]>`case when u.id is null then 'none' when u.status = 'disabled' then 'locked' when u.password_hash is null then 'invited' else 'active' end`.as('account')])
    .where('termId' in where ? 'm.term_id' : 'm.id', '=', 'termId' in where ? where.termId : where.id)
    .orderBy(sql`array_position(array['member', 'substitute', 'sbv', 'jav', 'office'], m.kind)`).orderBy('m.list_label').orderBy('m.list_place').orderBy(sql`m.votes desc nulls last`).orderBy('p.last_name').orderBy('m.starts_on').execute();
  return rows.map((m) => ({
    id: m.id, termId: m.term_id, person: { id: m.person_id, name: m.name }, kind: m.kind, office: m.office, listLabel: m.list_label, listPlace: m.list_place, votes: m.votes, gender: m.gender,
    startsOn: m.starts_on, endsOn: m.ends_on, endReason: m.end_reason, allowedOn: m.allowed_on, casesAllowedOn: m.cases_allowed_on, account: m.account, version: versionOf(m.updated_at),
  }));
}
const mandateDto = async (db: Db, id: string) => (await mandates(db, { id }))[0]!;

/** Running and coming offices of a term. */
const offices = async (db: Db, termId: string) => (await db.selectFrom('council_office as o').innerJoin('mandate as m', 'm.id', 'o.mandate_id').selectAll('o').where('m.term_id', '=', termId)
  .where(sql<boolean>`coalesce(o.ends_on, 'infinity') >= br_today(o.organization_id)`).orderBy('o.office').orderBy('o.starts_on').execute())
  .map((o) => ({ id: o.id, mandateId: o.mandate_id, office: o.office, startsOn: o.starts_on, endsOn: o.ends_on }));

const runs = (m: { startsOn: string; endsOn: string | null }, day: string) => m.startsOn <= day && (!m.endsOn || m.endsOn >= day);

/** A term that can still change, locked. */
async function openTerm(tx: Db, actor: Actor, id: string) {
  const t = await tx.selectFrom('council_term').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
  if (!t) throw notFound('Amtszeit');
  if (t.ended_on && t.ended_on < (await orgToday(tx, actor.organizationId))) throw new Problem(409, 'term-ended', 'Diese Amtszeit ist vorbei und bleibt, wie sie ist.');
  return t;
}

/** A mandate that is not over yet, locked. */
export async function openMandate(tx: Db, actor: Actor, id: string) {
  const m = await tx.selectFrom('mandate').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
  if (!m) throw notFound('Mandat');
  if (m.ends_on && m.ends_on < (await orgToday(tx, actor.organizationId))) throw new Problem(409, 'mandate-ended', 'Dieses Mandat ist beendet und bleibt, wie es ist.');
  return m;
}

/** On no day to come more members than seats, or than the smaller number the chair has set. The trigger mandate_seats only looks when a mandate changes. */
async function assertSeats(tx: Db, termId: string) {
  const { rows: [r] } = await sql<{ ok: boolean }>`
    select not exists (select 1 from mandate d where d.term_id = t.id and d.kind = 'member' and (d.ends_on is null or d.ends_on >= br_today(t.organization_id))
      and (select count(*) from mandate m where m.term_id = t.id and m.kind = 'member' and greatest(d.starts_on, br_today(t.organization_id)) <@ daterange(m.starts_on, m.ends_on, '[]')) > br_base(t.id)) as ok
    from council_term t where t.id = ${termId}`.execute(tx);
  if (!r?.ok) throw refusal('mandate_seats', 'Es wären mehr Mitglieder als Sitze. Prüf unter Amtszeit auch, ob dort eine kleinere Zahl eingetragen ist.');
}

type SeatInput = z.output<typeof mandatePatch>;
/** Columns for what was sent. List, votes and gender only decide who follows whom, so nothing of it is kept for SBV, JAV and office staff. */
const columns = (kind: MandateKind, b: SeatInput) => Object.fromEntries(Object.entries({
  ...((kind === 'member' || kind === 'substitute') && { list_label: b.listLabel, list_place: b.listPlace, votes: b.votes, gender: b.gender }),
  allowed_on: b.allowedOn, cases_allowed_on: b.casesAllowedOn,
}).filter(([, v]) => v !== undefined)) as Partial<Selectable<MandateTable>>;

async function assertResolved(tx: Db, actor: Actor, b: SeatInput) {
  const today = await orgToday(tx, actor.organizationId);
  if ([b.allowedOn, b.casesAllowedOn].some((d) => d && d > today)) throw new Problem(422, 'resolution-in-future', 'Der Tag des Beschlusses liegt in der Zukunft.');
}

/** Terms, mandates and offices. Rights follow from them, so every ending asks assertChairLeft (br/council.ts). */
export const councilRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  /** One change of the council at a time, so that two at once cannot remove the last chair. */
  const change = <T>(actor: Actor, work: (tx: Db) => Promise<T>) => db.transaction().execute(async (tx) => {
    await lockCouncil(tx, actor.organizationId);
    return work(tx);
  });

  app.get('/council', { config: { right: 'council:read' }, schema: { tags, summary: 'Das Gremium: Amtszeit, Mandate, Ämter, freie Sitze, Hinweise', response: { 200: councilPage } } }, async (req): Promise<CouncilPage> => {
    const actor = requireActor(req);
    const today = await orgToday(db, actor.organizationId);
    const t = await activeTerm(db, actor.organizationId);
    const next = await db.selectFrom('council_term').selectAll().where('organization_id', '=', actor.organizationId).where('id', '<>', t.id).where((eb) => eb.or([eb('active', '=', false), eb('starts_on', '>', today)])).executeTakeFirst();
    const [now, coming, held] = await Promise.all([mandates(db, { termId: t.id }), next ? mandates(db, { termId: next.id }) : [], offices(db, t.id)]);
    const members = now.filter((m) => m.kind === 'member' && runs(m, today));
    const minority = members.filter((m) => m.gender === t.minority_gender).length;
    const freeSeats = Math.max(0, (t.reduced_to ?? t.seats) - members.length);
    return {
      term: termDto(t), next: next ? termDto(next) : null, mandates: now, nextMandates: coming, offices: next?.active ? [...held, ...(await offices(db, next.id))] : held, freeSeats,
      minorityCount: t.minority_min === null ? null : minority,
      hints: [
        ...(today > t.regular_end_on ? ['term_over' as const] : []),
        ...(freeSeats ? ['free_seats' as const] : []),
        // Only when nobody's missing entry could make up for it.
        ...(t.minority_min !== null && minority + members.filter((m) => !m.gender).length < t.minority_min ? ['minority_below_minimum' as const] : []),
        ...(members.filter((m) => m.office && m.account === 'active').length < 2 ? ['no_deputy_account' as const] : []),
        ...(t.seats >= 9 ? ['committee' as const] : []),
      ],
    };
  });

  app.post('/council-terms', { config: { right: 'council:write' }, schema: { tags, summary: 'Nächste Amtszeit vorbereiten; sie gibt noch keine Rechte', body: termInput, response: { 201: term } } }, async (req, reply) => {
    const actor = requireActor(req), b = req.body;
    const t = await change(actor, async (tx) => {
      const now = await activeTerm(tx, actor.organizationId);
      if (await tx.selectFrom('council_term').select('id').where('organization_id', '=', actor.organizationId).where('id', '<>', now.id).where((eb) => eb.or([eb('active', '=', false), eb('starts_on', '>', now.starts_on)])).executeTakeFirst()) throw new Problem(409, 'next-term-exists', 'Die nächste Amtszeit ist schon vorbereitet.');
      if (b.startsOn <= now.starts_on) throw new Problem(422, 'term-too-early', 'Die nächste Amtszeit beginnt nach der jetzigen.');
      const row = await tx.insertInto('council_term').values({ organization_id: actor.organizationId, seats: b.seats, election: b.election, minority_gender: b.minorityGender, minority_min: b.minorityMin, starts_on: b.startsOn, regular_end_on: b.regularEndOn }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'council_term.prepared', entityType: 'council_term', entityId: row.id, diff: { seats: [null, b.seats], startsOn: [null, b.startsOn] } });
      return row;
    });
    return reply.code(201).send(termDto(t));
  });

  app.patch('/council-terms/:id', { config: { right: 'council:write' }, schema: { tags, summary: 'Amtszeit ändern (mit If-Match)', params: idParam, body: termPatch, response: { 200: term } } }, async (req, reply) => {
    const actor = requireActor(req), b = req.body;
    const t = await change(actor, async (tx) => {
      const before = await openTerm(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(before.updated_at));
      const diff = diffOf<Record<string, unknown>>({ ...before }, { seats: b.seats, reduced_to: b.reducedTo, reduced_reason: b.reducedReason, election: b.election, minority_gender: b.minorityGender, minority_min: b.minorityMin, regular_end_on: b.regularEndOn }, new Set(['reduced_reason']));
      if (!Object.keys(diff).length) return before;
      const row = await tx.updateTable('council_term').set({ seats: b.seats, reduced_to: b.reducedTo, reduced_reason: b.reducedReason, election: b.election, minority_gender: b.minorityGender, minority_min: b.minorityMin, regular_end_on: b.regularEndOn })
        .where('id', '=', before.id).returningAll().executeTakeFirstOrThrow();
      await assertSeats(tx, row.id);
      await audit(tx, actor.organizationId, actor, { action: 'council_term.updated', entityType: 'council_term', entityId: row.id, diff });
      return row;
    });
    setETag(reply, versionOf(t.updated_at));
    return termDto(t);
  });

  app.post('/council-terms/:id/activate', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Vorbereitete Amtszeit beginnen lassen; die alte endet am Tag davor', params: idParam, body: activateInput, response: { 200: z.object({ ended: term, active: term, /** planned by the council whose term ends, for a day after it */ meetings: z.array(z.object({ id: z.uuid(), heldOn: z.string() })) }) } } }, async (req) => {
    const actor = requireActor(req), { from, chairMandateId, deputyMandateId } = req.body, lastDay = addDays(from, -1);
    return change(actor, async (tx) => {
      const next = await openTerm(tx, actor, req.params.id);
      if (next.active) throw new Problem(409, 'term-active', 'Diese Amtszeit ist schon eingeschaltet.');
      const old = await activeTerm(tx, actor.organizationId);
      if (from <= old.starts_on) throw new Problem(422, 'term-too-early', 'Die nächste Amtszeit beginnt nach der jetzigen.');
      const ofOld = tx.selectFrom('mandate').select('id').where('term_id', '=', old.id);
      await tx.deleteFrom('council_office').where('mandate_id', 'in', ofOld).where('starts_on', '>=', from).execute();
      await tx.updateTable('council_office').set({ ends_on: lastDay }).where('mandate_id', 'in', ofOld).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>', lastDay)])).execute();
      await tx.updateTable('mandate').set({ ends_on: lastDay }).where('term_id', '=', old.id).where('starts_on', '<=', lastDay).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>', lastDay)])).execute();
      const ended = await tx.updateTable('council_term').set({ ended_on: lastDay }).where('id', '=', old.id).returningAll().executeTakeFirstOrThrow();
      const active = await tx.updateTable('council_term').set({ starts_on: from, active: true }).where('id', '=', next.id).returningAll().executeTakeFirstOrThrow();
      // Whoever was to begin with the term begins with it, also when its first day has moved.
      await tx.updateTable('mandate').set({ starts_on: from }).where('term_id', '=', next.id).where((eb) => eb.or([eb('starts_on', '=', next.starts_on), eb('starts_on', '<', from)])).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', from)])).execute();
      for (const [what, id] of [['chair', chairMandateId], ['deputy', deputyMandateId]] as const) if (id) await giveOffice(tx, actor, next.id, id, what, from);
      await assertChairLeft(tx, actor.organizationId);
      await audit(tx, actor.organizationId, actor, { action: 'council_term.activated', entityType: 'council_term', entityId: next.id, diff: { startsOn: [next.starts_on, from], lastDayBefore: [old.regular_end_on, lastDay] } });
      const planned = await tx.selectFrom('meeting').leftJoin('minutes', 'minutes.meeting_id', 'meeting.id').select(['meeting.id', 'held_on']).where('term_id', '=', old.id).where('held_on', '>', lastDay).where('cancelled_at', 'is', null).where('minutes.meeting_id', 'is', null).orderBy('held_on').execute();
      return { ended: termDto(ended), active: termDto(active), meetings: planned.map((m) => ({ id: m.id, heldOn: m.held_on })) };
    });
  });

  app.post('/mandates', { config: { right: 'council:write' }, schema: { tags, summary: 'Mandat eintragen: Mitglied, Ersatz, SBV, JAV oder Büro', body: mandateInput, response: { 201: mandate } } }, async (req, reply) => {
    const actor = requireActor(req), { termId, person, kind, startsOn, ...b } = req.body;
    const m = await change(actor, async (tx) => {
      const t = await openTerm(tx, actor, termId);
      if (startsOn < t.starts_on) throw new Problem(422, 'mandate-before-term', 'Das Mandat beginnt frühestens mit der Amtszeit.');
      await assertResolved(tx, actor, b);
      const p = await findOrCreatePerson(tx, actor.organizationId, person);
      const { id } = await tx.insertInto('mandate').values({ ...columns(kind, b), organization_id: actor.organizationId, term_id: t.id, person_id: p.id, kind, starts_on: startsOn }).returning('id').executeTakeFirstOrThrow();
      if (kind === 'member') await assertSeats(tx, t.id);
      await audit(tx, actor.organizationId, actor, { action: 'mandate.created', entityType: 'mandate', entityId: id, personId: p.id, diff: { kind: [null, kind], startsOn: [null, startsOn] } });
      return mandateDto(tx, id);
    });
    return reply.code(201).send(m);
  });

  app.patch('/mandates/:id', { config: { right: 'council:write' }, schema: { tags, summary: 'Platz, Stimmen, Geschlecht oder Tage der Beschlüsse ändern (mit If-Match)', params: idParam, body: mandatePatch, response: { 200: mandate } } }, async (req, reply) => {
    const actor = requireActor(req);
    const m = await change(actor, async (tx) => {
      const before = await openMandate(tx, actor, req.params.id);
      assertIfMatch(req, versionOf(before.updated_at));
      await assertResolved(tx, actor, req.body);
      const set = columns(before.kind, req.body), diff = diffOf<Record<string, unknown>>({ ...before }, set, new Set(['gender']));
      if (Object.keys(diff).length) {
        await tx.updateTable('mandate').set(set).where('id', '=', before.id).execute();
        await audit(tx, actor.organizationId, actor, { action: 'mandate.updated', entityType: 'mandate', entityId: before.id, personId: before.person_id, diff });
      }
      return mandateDto(tx, before.id);
    });
    setETag(reply, m.version);
    return m;
  });

  app.post('/mandates/:id/end', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Mandat beenden; die Antwort schlägt vor, wer nachrückt', params: idParam, body: mandateEnd, response: { 200: z.object({ mandate, moveUp: standInProposal.nullable() }) } } }, async (req) => {
    const actor = requireActor(req), { lastDay, reason } = req.body;
    return change(actor, async (tx) => {
      const before = await openMandate(tx, actor, req.params.id);
      // An office that would begin later never does, and must not keep the place of the next holder.
      await tx.deleteFrom('council_office').where('mandate_id', '=', before.id).where('starts_on', '>', lastDay).execute();
      await tx.updateTable('council_office').set({ ends_on: lastDay }).where('mandate_id', '=', before.id).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>', lastDay)])).execute();
      await tx.updateTable('mandate').set({ ends_on: lastDay, end_reason: reason }).where('id', '=', before.id).execute();
      await assertChairLeft(tx, actor.organizationId);
      await audit(tx, actor.organizationId, actor, { action: 'mandate.ended', entityType: 'mandate', entityId: before.id, personId: before.person_id, diff: { lastDay: [before.ends_on, lastDay] } });
      return { mandate: await mandateDto(tx, before.id), moveUp: before.kind === 'member' ? await proposeStandIn(tx, actor.organizationId, { mandateId: before.id, day: addDays(lastDay, 1) }) : null };
    });
  });

  app.post('/mandates/:id/move-up', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Ersatzmitglied rückt ab einem Tag nach', params: idParam, body: mandateMoveUp, response: { 200: z.object({ ended: mandate, member: mandate }) } } }, async (req) => {
    const actor = requireActor(req), { from, reason } = req.body;
    return change(actor, async (tx) => {
      const before = await openMandate(tx, actor, req.params.id);
      if (before.kind !== 'substitute') throw new Problem(409, 'not-a-substitute', 'Nachrücken kann nur ein Ersatzmitglied.');
      if (from <= before.starts_on || (before.ends_on && before.ends_on < from)) throw new Problem(422, 'move-up-day', 'An diesem Tag kann das Ersatzmitglied nicht nachrücken.', 'Es muss am Tag davor schon und an diesem Tag noch Ersatzmitglied sein.');
      await tx.updateTable('mandate').set({ ends_on: addDays(from, -1), end_reason: reason }).where('id', '=', before.id).execute();
      const { id } = await tx.insertInto('mandate').values({ organization_id: actor.organizationId, term_id: before.term_id, person_id: before.person_id, kind: 'member', list_label: before.list_label, list_place: before.list_place, votes: before.votes, gender: before.gender, starts_on: from, ends_on: before.ends_on }).returning('id').executeTakeFirstOrThrow();
      await assertSeats(tx, before.term_id);
      await assertChairLeft(tx, actor.organizationId);
      await audit(tx, actor.organizationId, actor, { action: 'mandate.moved_up', entityType: 'mandate', entityId: id, personId: before.person_id, diff: { kind: ['substitute', 'member'], startsOn: [null, from] } });
      return { ended: await mandateDto(tx, before.id), member: await mandateDto(tx, id) };
    });
  });

  app.post('/council-offices', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Vorsitz oder Stellvertretung besetzen; das bisherige Amt endet am Tag davor', body: officeInput, response: { 201: z.array(office) } } }, async (req, reply) => {
    const actor = requireActor(req), { mandateId, startsOn } = req.body;
    const held = await change(actor, async (tx) => {
      const m = await openMandate(tx, actor, mandateId);
      const t = await openTerm(tx, actor, m.term_id);
      // An office of the next term would end the one of today before anybody knows the first day.
      if (!t.active) throw new Problem(409, 'term-not-active', 'Diese Amtszeit hat noch nicht begonnen.', 'Vorsitz und Stellvertretung trägst Du ein, wenn Du sie beginnen lässt.');
      await giveOffice(tx, actor, t.id, m.id, req.body.office, startsOn);
      await assertChairLeft(tx, actor.organizationId);
      return offices(tx, t.id);
    });
    return reply.code(201).send(held);
  });
};

/** Gives an office from a day on. The former holder of it and another office of the same person end the day before. Call it under lockCouncil, assertChairLeft after it. */
async function giveOffice(tx: Db, actor: Actor, termId: string, mandateId: string, what: 'chair' | 'deputy', from: string) {
  const m = await tx.selectFrom('mandate').selectAll().where('id', '=', mandateId).where('term_id', '=', termId).executeTakeFirst();
  if (!m) throw notFound('Mandat');
  if (m.kind !== 'member' || !runs({ startsOn: m.starts_on, endsOn: m.ends_on }, from)) throw new Problem(409, 'office-needs-member', 'Dieses Amt übernimmt nur, wer an diesem Tag Mitglied ist.');
  const today = await orgToday(tx, actor.organizationId);
  const before = await tx.selectFrom('council_office').selectAll().where('organization_id', '=', actor.organizationId).where((eb) => eb.or([eb('office', '=', what), eb('mandate_id', '=', m.id)])).where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', from)])).execute();
  for (const o of before) {
    if (o.office === what && o.mandate_id === m.id && o.starts_on <= from) throw refusal('office_one_holder', 'Diese Person hat das Amt an diesem Tag schon.');
    if (o.starts_on < from) await tx.updateTable('council_office').set({ ends_on: addDays(from, -1) }).where('id', '=', o.id).execute();
    // Entered today or for later and now replaced: it never counted. What was in force before today stays.
    else if (o.starts_on >= today) await tx.deleteFrom('council_office').where('id', '=', o.id).execute();
    else throw refusal('office_one_holder');
  }
  const { id } = await tx.insertInto('council_office').values({ organization_id: actor.organizationId, mandate_id: m.id, office: what, starts_on: from, ends_on: m.ends_on }).returning('id').executeTakeFirstOrThrow();
  await audit(tx, actor.organizationId, actor, { action: 'council_office.given', entityType: 'council_office', entityId: id, personId: m.person_id, diff: { office: [null, what], startsOn: [null, from] } });
}
