import type { FastifyPluginAsync } from 'fastify';
import { absenceRoutes } from './absences.ts';
import { accountRoutes } from './accounts.ts';
import { agendaRoutes } from './agenda.ts';
import { caseRoutes } from './cases.ts';
import { conceptRoutes } from './concept.ts';
import { councilRoutes } from './council.ts';
import { deadlineRoutes } from './deadlines.ts';
import { importRoutes } from './imports.ts';
import { invitationRoutes } from './invitations.ts';
import { meetingRoutes } from './meetings.ts';
import { minutesRoutes } from './minutes.ts';
import { replyRoutes } from './replies.ts';
import { resolutionRoutes } from './resolutions.ts';
import { retentionRoutes } from './retention.ts';
import { sessionRoutes } from './sessions.ts';
import { councilSettingsRoutes } from './settings.ts';

/**
 * The council's own API (design section 2). `config.right`, `own` and `stepUp` are checked by the gate before a handler
 * runs (br/gate.ts); tests/br/attacks.test.ts holds them against the tables of the design.
 */
export const brRoutes: FastifyPluginAsync = async (app) => {
  for (const r of [councilSettingsRoutes, caseRoutes, replyRoutes, deadlineRoutes, councilRoutes, accountRoutes, absenceRoutes, meetingRoutes, agendaRoutes, invitationRoutes, sessionRoutes, resolutionRoutes, minutesRoutes, importRoutes, retentionRoutes, conceptRoutes]) await app.register(r);
};
