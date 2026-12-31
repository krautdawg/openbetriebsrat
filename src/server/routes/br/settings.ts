import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { type Selectable, sql } from 'kysely';
import { agentsInput, councilMe, councilSettingsAnswer, councilSettingsPatch, councilSetup, factorInput, localFits, type CouncilSettings, type CouncilSettingsAnswer } from '../../../shared/br/settings.ts';
import { HOSTING_SHAPES, type HostingShape, type Land, type LocalHoliday } from '../../../shared/br/common.ts';
import { periodsOf, type Place } from '../../../shared/br/deadline.ts';
import { audit, diffOf } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { factsOf, placeOf } from '../../br/access.ts';
import { activeTerm, lockCouncil } from '../../br/council.ts';
import type { CouncilSettingsTable } from '../../br/tables.ts';
import { config } from '../../config.ts';
import type { Db } from '../../db.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { Problem } from '../../http/problem.ts';
import { msg } from '../../lang/index.ts';
import type { UiLang } from '../../../shared/lang.ts';
import type { Actor } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

type Row = Selectable<CouncilSettingsTable>;
const tags = ['council'];

const dto = (r: Row): CouncilSettings => ({
  employerName: r.employer_name, establishment: r.establishment, land: r.land, localHolidays: r.local_holidays as LocalHoliday[], overTwenty: r.over_twenty, hostingShape: r.hosting_shape,
  officeClosesAt: r.office_closes_at.slice(0, 5), inviteDays: r.invite_days, rulesAdoptedOn: r.rules_adopted_on, videoClauseOn: r.video_clause_on, factorForCases: r.factor_for_cases,
  agents: r.agents_enabled_at ? { enabledAt: r.agents_enabled_at.toISOString(), resolutionOn: r.agents_resolution_on! } : null, version: versionOf(r.updated_at),
});
const answer = (r: Row | undefined, lang: UiLang, movedCases?: number): CouncilSettingsAnswer => ({
  settings: r ? dto(r) : null, setUp: !!r, movedCases, hostingFixed: config.hostingShape || null,
  hostingNotes: Object.fromEntries(HOSTING_SHAPES.map((s) => [s, msg(lang, `br.hosting.${s}`)])) as Record<HostingShape, string>,
});
const assertLocal = (land: Land, local: readonly LocalHoliday[]) => {
  if (!localFits(land, local)) throw new Problem(422, 'holiday-not-in-land', 'Diesen örtlichen Feiertag gibt es in Eurem Bundesland nicht.');
};
const assertHosting = (shape: HostingShape | undefined) => {
  if (shape && config.hostingShape && shape !== config.hostingShape) throw new Problem(422, 'hosting-fixed', 'Wer den Server betreibt, steht für diese Installation fest.');
};
/** First of all: who has none would lock themselves out. */
const assertOwnFactor = (actor: Actor) => {
  if (!actor.mfa?.enrolled) throw new Problem(409, 'own-factor-first', 'Richte zuerst Deinen eigenen zweiten Faktor ein.', 'Einstellungen → Sicherheit, dann komm hierher zurück.');
};

/** Open cases whose last day is another one with the new holidays. */
async function moved(tx: Db, organizationId: string, before: Place, after: Place) {
  const cases = await tx.selectFrom('council_case').selectAll().where('organization_id', '=', organizationId).where('closed_on', 'is', null).execute();
  if (!cases.length) return 0;
  const replies = await tx.selectFrom('case_reply').select(['case_id', 'kind', 'delivered_on', 'voided_at']).where('case_id', 'in', cases.map((c) => c.id)).execute();
  return cases.filter((c) => {
    const facts = factsOf(c, replies.filter((r) => r.case_id === c.id));
    const days = (p: Place) => periodsOf(facts, p).map((x) => `${x.endsOn} ${x.actBy}`).join();
    return days(before) !== days(after);
  }).length;
}

export const councilSettingsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const load = (tx: Db, organizationId: string) => tx.selectFrom('council_settings').selectAll().where('organization_id', '=', organizationId);
  const locked = async (tx: Db, organizationId: string) => {
    const r = await load(tx, organizationId).forUpdate().executeTakeFirst();
    if (!r) throw new Problem(409, 'council-not-set-up', 'Euer Betriebsrat ist noch nicht fertig eingerichtet.', 'Der Vorsitz trägt zuerst Betrieb, Bundesland und Amtszeit ein.');
    return r;
  };
  /** Writes the columns that differ, with one audit entry. */
  async function change(tx: Db, actor: Actor, before: Row, set: Partial<Row>, action: string) {
    const diff = diffOf<Record<string, unknown>>({ ...before, local_holidays: before.local_holidays.join() }, { ...set, ...(set.local_holidays && { local_holidays: set.local_holidays.join() }) });
    if (!Object.keys(diff).length) return before;
    const after = await tx.updateTable('council_settings').set(set).where('organization_id', '=', actor.organizationId).returningAll().executeTakeFirstOrThrow();
    await audit(tx, actor.organizationId, actor, { action, entityType: 'council_settings', entityId: actor.organizationId, diff });
    return after;
  }

  app.get('/council/me', { config: { own: 'account' }, schema: { tags, summary: 'Eigenes Mandat, Amt und die Sitzungen, zu denen ich eingeladen bin', response: { 200: councilMe } } }, async (req) => {
    const actor = requireActor(req);
    const setUp = !!(await load(db, actor.organizationId).executeTakeFirst());
    if (!actor.userId) return { setUp, mandate: null, office: null, meetings: [] };
    const day = (from: string, to: string) => sql<boolean>`br_today(m.organization_id) <@ daterange(${sql.ref(from)}, ${sql.ref(to)}, '[]')`;
    const m = await db.selectFrom('mandate as m').innerJoin('person_account as a', 'a.person_id', 'm.person_id').innerJoin('council_term as t', 't.id', 'm.term_id')
      .leftJoin('council_office as o', (j) => j.onRef('o.mandate_id', '=', 'm.id').on(day('o.starts_on', 'o.ends_on')))
      .select(['m.id', 'm.kind', 'm.starts_on', 'm.ends_on', 'o.office']).where('a.user_id', '=', actor.userId).where('t.active', '=', true).where(day('m.starts_on', 'm.ends_on')).where(day('t.starts_on', 't.ended_on'))
      .orderBy(sql`o.office is null`).orderBy('m.starts_on').executeTakeFirst();
    const meetings = await db.selectFrom('participant as p').innerJoin('mandate as m', 'm.id', 'p.mandate_id').innerJoin('person_account as a', 'a.person_id', 'm.person_id').innerJoin('meeting as g', 'g.id', 'p.meeting_id')
      .select(['g.id', 'g.held_on', 'g.starts_at', 'g.place']).distinct().where('a.user_id', '=', actor.userId).where('p.invited_at', 'is not', null).where('g.cancelled_at', 'is', null)
      .where(sql<boolean>`p.reply is distinct from 'no'`).where(sql<boolean>`g.held_on >= br_today(g.organization_id)`).orderBy('g.held_on').orderBy('g.starts_at').execute();
    return {
      setUp, office: m?.office ?? null, mandate: m ? { id: m.id, kind: m.kind, startsOn: m.starts_on, endsOn: m.ends_on } : null,
      meetings: meetings.map((g) => ({ id: g.id, heldOn: g.held_on, startsAt: g.starts_at.slice(0, 5), place: g.place })),
    };
  });

  app.get('/council/settings', { config: { right: 'council:read' }, schema: { tags, summary: 'Einstellungen des Betriebsrats und wer die Daten technisch lesen kann', response: { 200: councilSettingsAnswer } } }, async (req, reply) => {
    const r = await load(db, requireActor(req).organizationId).executeTakeFirst();
    if (r) setETag(reply, versionOf(r.updated_at));
    return answer(r, req.uiLang);
  });

  app.post('/council/setup', { config: { right: 'council:write' }, schema: { tags, summary: 'Betriebsrat einrichten: Betrieb, Bundesland, Amtszeit, Amt und Betrieb des Servers (einmal)', body: councilSetup, response: { 201: councilSettingsAnswer } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { office, term, ...b } = req.body;
    assertLocal(b.land, b.localHolidays);
    assertHosting(b.hostingShape);
    const r = await db.transaction().execute(async (tx) => {
      await lockCouncil(tx, actor.organizationId);
      if (await load(tx, actor.organizationId).executeTakeFirst()) throw new Problem(409, 'already-set-up', 'Der Betriebsrat ist schon eingerichtet.', 'Ändere die Angaben unter Einstellungen → Betriebsrat.');
      if (term.startsOn > (await orgToday(tx, actor.organizationId))) throw new Problem(422, 'term-starts-later', 'Die Amtszeit muss schon laufen.', 'Trag den Tag ein, an dem Euer jetziger Betriebsrat begonnen hat.');
      // The provisional term of createCouncil becomes the real one. The mandate moves first with it, so the rights never end in between.
      const t = await activeTerm(tx, actor.organizationId);
      await tx.updateTable('council_term').set({ seats: term.seats, election: term.election, minority_gender: term.minorityGender, minority_min: term.minorityMin, starts_on: term.startsOn, regular_end_on: term.regularEndOn }).where('id', '=', t.id).execute();
      const provisional = await tx.updateTable('mandate').set({ starts_on: term.startsOn }).where('term_id', '=', t.id).where('ends_on', 'is', null).returning('id').execute();
      await tx.updateTable('council_office').set({ starts_on: term.startsOn, office }).where('mandate_id', 'in', provisional.map((m) => m.id)).execute();
      const row = await tx.insertInto('council_settings').values({ organization_id: actor.organizationId, employer_name: b.employerName, establishment: b.establishment, land: b.land, local_holidays: b.localHolidays, over_twenty: b.overTwenty, hosting_shape: b.hostingShape }).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'council_settings.set_up', entityType: 'council_settings', entityId: actor.organizationId, diff: { land: [null, b.land], seats: [t.seats, term.seats], office: [null, office], startsOn: [t.starts_on, term.startsOn], hostingShape: [null, b.hostingShape] } });
      return row;
    });
    setETag(reply, versionOf(r.updated_at));
    return reply.code(201).send(answer(r, req.uiLang));
  });

  app.patch('/council/settings', { config: { right: 'council:write' }, schema: { tags, summary: 'Einstellungen des Betriebsrats ändern (mit If-Match); nennt die offenen Anfragen mit einem anderen letzten Tag', body: councilSettingsPatch, response: { 200: councilSettingsAnswer } } }, async (req, reply) => {
    const actor = requireActor(req), b = req.body;
    assertHosting(b.hostingShape);
    const { row, cases } = await db.transaction().execute(async (tx) => {
      const before = await locked(tx, actor.organizationId);
      assertIfMatch(req, versionOf(before.updated_at));
      const place = b.land !== undefined || b.localHolidays !== undefined;
      if (place) assertLocal(b.land ?? before.land, b.localHolidays ?? (before.local_holidays as LocalHoliday[]));
      const set: Partial<Row> = Object.fromEntries(Object.entries({
        employer_name: b.employerName, establishment: b.establishment, land: b.land, local_holidays: b.localHolidays, over_twenty: b.overTwenty, hosting_shape: b.hostingShape,
        office_closes_at: b.officeClosesAt === before.office_closes_at.slice(0, 5) ? undefined : b.officeClosesAt, invite_days: b.inviteDays, rules_adopted_on: b.rulesAdoptedOn, video_clause_on: b.videoClauseOn,
      }).filter(([, v]) => v !== undefined));
      const after = await change(tx, actor, before, set, 'council_settings.updated');
      return { row: after, cases: place ? await moved(tx, actor.organizationId, placeOf(before), placeOf(after)) : undefined };
    });
    setETag(reply, versionOf(row.updated_at));
    return answer(row, req.uiLang, cases);
  });

  app.put('/council/factor', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Zweiten Faktor für Personalfälle verlangen oder freistellen', body: factorInput, response: { 200: councilSettingsAnswer } } }, async (req) => {
    const actor = requireActor(req), { required } = req.body;
    if (required) assertOwnFactor(actor);
    const r = await db.transaction().execute(async (tx) => change(tx, actor, await locked(tx, actor.organizationId), { factor_for_cases: required }, required ? 'council_settings.factor_on' : 'council_settings.factor_off'));
    return answer(r, req.uiLang);
  });

  app.put('/council/agents', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Zugriff für Agenten und API-Schlüssel ein- oder ausschalten; sie sehen Termine, neutrale Titel und Fristen, nie einen Personalfall', body: agentsInput, response: { 200: councilSettingsAnswer } } }, async (req) => {
    const actor = requireActor(req), b = req.body;
    if (b.enabled) assertOwnFactor(actor);
    const r = await db.transaction().execute(async (tx) => {
      const before = await locked(tx, actor.organizationId);
      if (!b.enabled) return change(tx, actor, before, { agents_enabled_at: null, agents_enabled_by: null, agents_resolution_on: null }, 'council_settings.agents_off');
      if (b.resolutionOn > (await orgToday(tx, actor.organizationId))) throw new Problem(422, 'resolution-in-future', 'Der Tag des Beschlusses liegt in der Zukunft.');
      // Switched on twice keeps the first day.
      return change(tx, actor, before, { agents_enabled_at: before.agents_enabled_at ?? new Date(), agents_enabled_by: before.agents_enabled_by ?? actor.userId, agents_resolution_on: b.resolutionOn }, 'council_settings.agents_on');
    });
    return answer(r, req.uiLang);
  });
};
