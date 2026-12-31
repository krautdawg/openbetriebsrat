import type { FastifyRequest } from 'fastify';
import { requireActor } from '../auth/session.ts';
import type { Db } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { type Actor, AGENT_OPERATIONS, invitedOnly, type Module, requirePermission, requireStepUp } from '../policy.ts';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** What the gate asks for before the handler runs. */
    right?: `${Module}:${'read' | 'write'}`;
    /**
     * Who gets past without that right; the handler then narrows the answer itself. `meeting`: stand-ins and guests, who
     * see only what they are invited to. `mandate`: anybody with a mandate, for their own entry. `account`: every sign-in.
     */
    own?: 'meeting' | 'mandate' | 'account';
    /** Needs a fresh confirmation (requireStepUp). */
    stepUp?: true;
  }
}

/** An agent's personal token or an organisation's API key: not the person at the keyboard. */
export const isAgent = (actor: Actor) => actor.kind === 'token' || actor.via === 'token';

const settingsOf = (db: Db, organizationId: string) => db.selectFrom('council_settings').select(['agents_enabled_at', 'factor_for_cases']).where('organization_id', '=', organizationId).executeTakeFirst();

/** Whether the council wants a second factor for personnel cases (policy.ts closes the module without one). */
export const factorForCases = async (db: Db, organizationId: string) => !!(await settingsOf(db, organizationId))?.factor_for_cases;

/** Open to every account: signing in, the own account, language, feedback. */
const OWN = /^\/api\/v1\/(auth|language|feedback|config|health|setup)(\/|$)/;
/** What works before the council is set up: that set-up itself, the settings, and in a hosted fork its billing page. */
const BEFORE_SETUP = /^\/api\/v1\/(council\/(settings|setup|factor|agents)|organization|users|roles|settings|overview|custom-fields|mail|mail-templates|api-tokens|personal-tokens|webhooks|audit-events|jobs|cloud\/billing)(\/|$)/;

/**
 * Runs before every API route (app.ts) and is closed by default, so a new route needs no rule of its own to stay shut:
 * agents and API keys reach AGENT_OPERATIONS and only while the switch is on, a stand-in or guest reaches the routes
 * marked `own`, an account without a mandate today reaches nothing but itself.
 */
export async function guardRequest(db: Db, req: FastifyRequest) {
  const actor = req.actor;
  const url = req.routeOptions.url;
  const schema = req.routeOptions.schema as { operationId?: string; security?: unknown[] } | undefined;
  // No route, or a public one: nothing here belongs to an account.
  if (!url || schema?.security?.length === 0) return;
  const { right, own, stepUp } = req.routeOptions.config;
  if (!actor) {
    // The chassis routes ask for the sign-in themselves; the council's own never reach their handler without one.
    if (right || own) requireActor(req);
    return;
  }
  const settings = await settingsOf(db, actor.organizationId);
  if (isAgent(actor)) {
    if (!settings?.agents_enabled_at) throw new Problem(403, 'agents-disabled', 'Der Zugriff für Agenten ist ausgeschaltet.', 'Der Vorsitz kann ihn unter Einstellungen → Betriebsrat einschalten.');
    if (!AGENT_OPERATIONS.includes(schema?.operationId ?? '')) throw new Problem(403, 'person-required', 'Das geht nur angemeldet im Browser, nicht mit einem API-Schlüssel oder Agenten-Token.', 'Agenten sehen Termine, neutrale Titel und Fristen, keine Personalfälle.');
  }
  if (OWN.test(url) || own === 'account') return;
  if (!settings && !BEFORE_SETUP.test(url)) throw new Problem(409, 'council-not-set-up', 'Euer Betriebsrat ist noch nicht fertig eingerichtet.', 'Der Vorsitz trägt zuerst Betrieb, Bundesland und Amtszeit ein.');
  if (!actor.grants.length) throw new Problem(403, 'no-mandate', 'Du hast heute kein Mandat im Betriebsrat.', 'Der Zugriff folgt aus dem Mandat und endet mit ihm.');
  if (invitedOnly(actor.grants)) {
    if (!own) throw new Problem(403, 'own-meetings-only', 'Du siehst nur die Sitzungen, zu denen Du eingeladen bist.');
  } else if (right && own !== 'mandate') {
    const [module, need] = right.split(':') as [Module, 'read' | 'write'];
    requirePermission(actor, module, need);
  }
  if (stepUp) requireStepUp(actor);
}
