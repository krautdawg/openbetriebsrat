import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { calculation, calculationQuery, statuteReference } from '../../../shared/br/cases.ts';
import { type CaseKind, KINDS_99 } from '../../../shared/br/common.ts';
import { periodsOf, stateOf } from '../../../shared/br/deadline.ts';
import { HOLIDAY_ACTS, HOLIDAYS_READ_ON } from '../../../shared/br/holidays.ts';
import { requireActor } from '../../auth/session.ts';
import { councilPlace } from '../../br/access.ts';
import { msg, type MsgKey } from '../../lang/index.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['council'];
const READ_ON = '2026-12-29';
const STATUTES: { kinds: CaseKind[]; paragraph: string; period: MsgKey; days: number | null; url: string }[] = [
  { kinds: [...KINDS_99], paragraph: '§ 99 Abs. 3 BetrVG', period: 'br.statute.week', days: 7, url: 'https://www.gesetze-im-internet.de/betrvg/__99.html' },
  { kinds: [...KINDS_99], paragraph: '§ 100 Abs. 2 BetrVG', period: 'br.statute.atOnce', days: null, url: 'https://www.gesetze-im-internet.de/betrvg/__100.html' },
  { kinds: ['dismissal_ordinary', 'dismissal_run_out', 'dismissal_both'], paragraph: '§ 102 Abs. 2 Satz 1 BetrVG', period: 'br.statute.week', days: 7, url: 'https://www.gesetze-im-internet.de/betrvg/__102.html' },
  { kinds: ['dismissal_extraordinary', 'dismissal_both'], paragraph: '§ 102 Abs. 2 Satz 3 BetrVG', period: 'br.statute.threeDays', days: 3, url: 'https://www.gesetze-im-internet.de/betrvg/__102.html' },
  { kinds: ['protected_person'], paragraph: '§ 103 BetrVG', period: 'br.statute.none', days: null, url: 'https://www.gesetze-im-internet.de/betrvg/__103.html' },
];

/** The calculation without a case: nothing is stored, no name goes in. Open to agents once they are switched on. */
export const deadlineRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/deadline-calculation', { config: { right: 'council:read' }, schema: { tags, summary: 'Frist aus Angaben berechnen, ohne Namen und ohne etwas zu speichern', querystring: calculationQuery, response: { 200: calculation } } }, async (req) => {
    const { organizationId } = requireActor(req);
    const { land, ...facts } = req.query;
    const own = await councilPlace(db, organizationId), today = await orgToday(db, organizationId);
    // The boxes for local holidays belong to the council's own state.
    const place = land && land !== own.land ? { land, closesAt: own.closesAt } : own;
    return { land: place.land, today, holidaysReadOn: HOLIDAYS_READ_ON, holidaySource: HOLIDAY_ACTS[place.land], periods: periodsOf(facts, place).map((p) => ({ ...p, state: stateOf(p, today) })) };
  });

  app.get('/statute-references', { config: { right: 'council:read' }, schema: { tags, summary: 'Fristen, die die App kennt, mit Paragraf, Fundstelle und Lesetag', response: { 200: z.array(statuteReference) } } }, async (req) =>
    STATUTES.map((s) => ({ ...s, period: msg(req.uiLang, s.period), readOn: READ_ON })));
};
