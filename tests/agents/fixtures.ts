import { sql } from 'kysely';
import { AGENT_OPERATIONS } from '../../src/server/policy.ts';
import { client, setupOrganization, userWithRole, type testApp } from '../helpers.ts';

type Ctx = Awaited<ReturnType<typeof testApp>>;
export type Who = 'owner' | 'staff' | 'reader';

/**
 * Lets agents reach these chassis routes for one test file. The product opens only dates, neutral titles and deadlines
 * (AGENT_OPERATIONS); the chassis tests of the tokens still need routes with people to prove rights, limits and the log.
 */
export const allowAgents = (...operationIds: string[]) => void (AGENT_OPERATIONS as string[]).push(...operationIds);

/** An organisation with one account per role: chair (owner), staff and reader of tests/helpers.ts; agents are on. */
export async function agentOrg(ctx: Ctx) {
  const { cookie: owner, me } = await setupOrganization(ctx.app);
  await enableAgents(ctx);
  const cookies: Record<Who, string> = {
    owner,
    staff: await userWithRole(ctx.app, owner, 'Mitarbeit', 'staff@example.org'),
    reader: await userWithRole(ctx.app, owner, 'Lesezugriff', 'reader@example.org'),
  };
  const userId = async (email: string) => (await ctx.db.selectFrom('app_user').select('id').where('email', '=', email).executeTakeFirstOrThrow()).id;
  const users: Record<Who, string> = { owner: me.id as string, staff: await userId('staff@example.org'), reader: await userId('reader@example.org') };
  return { cookies, users, as: (who: Who) => client(ctx.app, { cookie: cookies[who] }) };
}

/** Switches agents and API keys on for every council of the test database. */
export async function enableAgents(ctx: Pick<Ctx, 'db'>) {
  await sql`update council_settings s set agents_enabled_at = now(), agents_resolution_on = '2026-06-01', agents_enabled_by = (select id from app_user u where u.organization_id = s.organization_id order by created_at limit 1)`.execute(ctx.db);
}
