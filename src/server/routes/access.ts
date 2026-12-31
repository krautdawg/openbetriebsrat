import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  apiToken,
  apiTokenCreate,
  auditEvent,
  auditQuery,
  effectivePermissions,
  inviteResult,
  role,
  user,
  userPatch,
} from '../../shared/access.ts';
import { revokeAllTokens } from '../agents/tokens.ts';
import { audit } from '../audit.ts';
import { newInvite, sendInvite } from '../auth/invite.ts';
import { assertCanAdd } from '../limits.ts';
import { requireActor, sha256 } from '../auth/session.ts';
import { assertChairLeft, lockCouncil } from '../br/council.ts';
import type { Level } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { maskCustom, maskDiff, visibleDiffKeys } from '../persons/custom.ts';
import { overviewCounts } from '../../shared/auth.ts';
import { type Actor, AUDIT_MODULES, can, level, loadGrants, MODULES, requirePermission, requireStepUp, restrictedFields, requirePerson } from '../policy.ts';

const idParam = z.object({ id: z.uuid() });
const rightsFollowMandate = () => new Problem(409, 'rights-follow-mandate', 'Rechte folgen aus dem Mandat.', 'Trag Mandat, Amt oder Ersatz unter Gremium ein.');

const normalisePermissions = (p: Record<string, Level>) => Object.fromEntries(MODULES.map((m) => [m, p[m] ?? 'none'])) as Record<string, Level>;

export const accessRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  async function userDto(id: string) {
    const u = await db.selectFrom('app_user').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    const grants = await db
      .selectFrom('role_grant')
      .innerJoin('role', 'role.id', 'role_grant.role_id')
      .select(['role_grant.id', 'role_grant.role_id', 'role.name'])
      .where('role_grant.user_id', '=', id)
      .orderBy('role.name')
      .execute();
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      invited: !u.password_hash,
      lastLoginAt: u.last_login_at?.toISOString() ?? null,
      totpEnabled: !!u.totp_enabled_at || u.passkey_count > 0,
      grants: grants.map((g) => ({ id: g.id, roleId: g.role_id, roleName: g.name })),
    };
  }

  async function loadUser(actor: Actor, id: string) {
    const u = await db.selectFrom('app_user').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!u) throw notFound('Zugang');
    return u;
  }

  // ---------- Roles ----------

  app.get('/roles', { schema: { tags: ['access'], summary: 'Rollen (eingebaute und eigene)', response: { 200: z.array(role) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const rows = await db.selectFrom('role').selectAll().where('organization_id', '=', actor.organizationId).orderBy(sql`builtin_key is null`).orderBy('name').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, builtin: r.builtin_key !== null, permissions: normalisePermissions(r.permissions), restrictedFields: r.restricted_fields }));
  });

  // Nobody defines or hands out a right: it follows from mandate, office and invitation (design D5).
  for (const [method, url] of [['POST', '/roles'], ['PATCH', '/roles/:id'], ['DELETE', '/roles/:id'], ['POST', '/users']] as const) {
    app.route({ method, url, schema: { tags: ['access'], summary: 'Gibt es hier nicht: Rechte folgen aus dem Mandat (409)' }, handler: async (req) => {
      requirePermission(requireActor(req), 'settings', 'write');
      throw rightsFollowMandate();
    } });
  }

  // ---------- Users ----------

  app.get('/users', { schema: { tags: ['access'], summary: 'Zugänge zur Verwaltung', response: { 200: z.array(user) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const ids = await db.selectFrom('app_user').select('id').where('organization_id', '=', actor.organizationId).orderBy('name').execute();
    return Promise.all(ids.map((u) => userDto(u.id)));
  });

  app.post('/users/:id/invite', { schema: { tags: ['access'], summary: 'Neuen Einladungslink erzeugen (der alte wird ungültig)', params: idParam, body: z.object({}).optional(), response: { 200: inviteResult } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    requirePerson(actor);
    const u = await loadUser(actor, req.params.id);
    // An invitation is not a password reset: once the user has set a password, no new link.
    if (u.password_hash || u.totp_enabled_at || u.passkey_count > 0) throw new Problem(409, 'already-active', 'Der Zugang ist schon eingerichtet.');
    const invite = await db.transaction().execute(async (tx) => {
      await assertCanAdd(tx, actor.organizationId, 'invitation');
      const invite = await newInvite(tx, u.id);
      await audit(tx, actor.organizationId, actor, { action: 'user.invited', entityType: 'app_user', entityId: u.id });
      return invite;
    });
    return { user: await userDto(u.id), ...invite, mailed: await sendInvite(db, actor.organizationId, u, invite.inviteToken, req.uiLang) };
  });

  app.post('/users/:id/totp/reset', { schema: { tags: ['access'], summary: 'Zweiten Faktor eines Zugangs zurücksetzen (Authenticator-App, Passkeys, Wiederherstellungscodes); beendet seine Anmeldungen und Agenten-Tokens', params: idParam, body: z.object({}).optional(), response: { 200: user } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    requirePerson(actor);
    const u = await loadUser(actor, req.params.id);
    if (u.id === actor.userId) throw new Problem(409, 'self-reset', 'Deinen eigenen zweiten Faktor richtest Du unter Sicherheit neu ein.');
    await db.transaction().execute(async (tx) => {
      // The user row first: it is the lock every passkey route works under.
      await tx.updateTable('app_user').set({ totp_secret_encrypted: null, totp_pending_secret_encrypted: null, totp_enabled_at: null, totp_last_step: null, passkey_count: 0, updated_at: new Date() }).where('id', '=', u.id).execute();
      await tx.deleteFrom('webauthn_credential').where('user_id', '=', u.id).execute();
      await tx.deleteFrom('totp_recovery_code').where('user_id', '=', u.id).execute();
      await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
      await revokeAllTokens(tx, { organizationId: actor.organizationId, userId: u.id }, actor, 'secondFactorReset');
      await audit(tx, actor.organizationId, actor, { action: 'auth.totp_reset', entityType: 'app_user', entityId: u.id });
    });
    return userDto(u.id);
  });

  app.patch('/users/:id', { schema: { tags: ['access'], summary: 'Zugang ändern: Name, sperren/entsperren', params: idParam, body: userPatch, response: { 200: user } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'write');
    requireStepUp(actor);
    requirePerson(actor);
    if (req.body.grants !== undefined) throw rightsFollowMandate();
    const u = await loadUser(actor, req.params.id);
    if (req.body.status === 'disabled' && u.id === actor.userId) throw new Problem(409, 'self-disable', 'Du kannst Deinen eigenen Zugang nicht sperren.');
    await db.transaction().execute(async (tx) => {
      await lockCouncil(tx, actor.organizationId);
      const before = await userDto(u.id);
      if (req.body.name || req.body.status) {
        await tx.updateTable('app_user').set({ ...(req.body.name ? { name: req.body.name } : {}), ...(req.body.status ? { status: req.body.status } : {}), updated_at: new Date() }).where('id', '=', u.id).execute();
      }
      if (req.body.status === 'disabled') {
        await tx.deleteFrom('session').where('user_id', '=', u.id).execute();
        await revokeAllTokens(tx, { organizationId: actor.organizationId, userId: u.id }, actor);
      }
      await audit(tx, actor.organizationId, actor, { action: 'user.updated', entityType: 'app_user', entityId: u.id, diff: { name: [before.name, req.body.name ?? before.name], status: [before.status, req.body.status ?? before.status] } });
      if (req.body.status === 'disabled') await assertChairLeft(tx, actor.organizationId);
    });
    return userDto(u.id);
  });

  app.get('/users/:id/permissions', { schema: { tags: ['access'], summary: 'Rechte eines Zugangs heute, mit Grund und letztem Tag', params: idParam, response: { 200: effectivePermissions } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'settings', 'read');
    const u = await loadUser(actor, req.params.id);
    const subject: Actor = { kind: 'user', id: u.id, userId: u.id, name: u.name, organizationId: u.organization_id, grants: await loadGrants(db, u.id) };
    // The id of a grant is the id of the office, the mandate or the invitation it comes from.
    const { rows: reasons } = await sql<{ roleName: string; reason: 'office' | 'mandate' | 'invitation'; until: string | null }>`
      select r.name as "roleName", case when o.id is not null then 'office' when p.id is not null then 'invitation' else 'mandate' end as reason,
        case when p.id is not null then w.held_on else least(o.ends_on, m.ends_on, t.ended_on) end::text as until
      from role_grant g join role r on r.id = g.role_id
        left join council_office o on o.id = g.id
        left join participant p on p.id = g.id left join meeting w on w.id = p.meeting_id
        left join mandate m on m.id = coalesce(o.mandate_id, g.id) left join council_term t on t.id = m.term_id
      where g.user_id = ${u.id} order by r.name`.execute(db);
    return {
      modules: MODULES.map((m) => ({ module: m, level: level(subject, m) })),
      restrictedFields: [...restrictedFields(subject)],
      reasons,
    };
  });

  // ---------- API tokens ----------

  const tokenDto = async (actor: Actor) => {
    const rows = await db
      .selectFrom('api_token')
      .innerJoin('role', 'role.id', 'api_token.role_id')
      .select(['api_token.id', 'api_token.name', 'api_token.prefix', 'api_token.role_id', 'role.name as role_name', 'api_token.expires_at', 'api_token.last_used_at', 'api_token.revoked_at'])
      .where('api_token.organization_id', '=', actor.organizationId)
      .orderBy('api_token.created_at', 'desc')
      .execute();
    return rows.map((t) => ({
      id: t.id,
      name: t.name,
      prefix: t.prefix,
      roleId: t.role_id,
      roleName: t.role_name,
      expiresAt: t.expires_at.toISOString(),
      lastUsedAt: t.last_used_at?.toISOString() ?? null,
      revoked: t.revoked_at !== null,
    }));
  };

  app.get('/api-tokens', { schema: { tags: ['access'], summary: 'API-Schlüssel', response: { 200: z.array(apiToken) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'api', 'read');
    requirePerson(actor);
    return tokenDto(actor);
  });

  app.post(
    '/api-tokens',
    { schema: { tags: ['access'], summary: 'API-Schlüssel mit einer Rolle erstellen (wird nur einmal angezeigt)', body: apiTokenCreate, response: { 201: z.object({ token: z.string(), apiToken }) } } },
    async (req, reply) => {
      const actor = requireActor(req);
      requirePermission(actor, 'api', 'write');
      requireStepUp(actor);
      requirePermission(actor, 'settings', 'write');
      // Tokens cannot create tokens: a leaked key must not be able to mint more keys.
      requirePerson(actor);
      if (!(await db.selectFrom('role').select('id').where('id', '=', req.body.roleId).where('organization_id', '=', actor.organizationId).executeTakeFirst())) throw notFound('Rolle');
      const prefix = randomBytes(4).toString('hex');
      const token = `ov_${prefix}_${randomBytes(32).toString('base64url')}`;
      const id = await db.transaction().execute(async (tx) => {
        const t = await tx
          .insertInto('api_token')
          .values({
            organization_id: actor.organizationId,
            name: req.body.name,
            prefix,
            token_hash: sha256(token),
            role_id: req.body.roleId,
            created_by: actor.userId,
            expires_at: new Date(Date.now() + req.body.expiresInDays * 86_400_000),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'api_token.created', entityType: 'api_token', entityId: t.id, diff: { name: [null, req.body.name], roleId: [null, req.body.roleId] } });
        return t.id;
      });
      reply.status(201);
      return { token, apiToken: (await tokenDto(actor)).find((t) => t.id === id)! };
    },
  );

  app.post('/api-tokens/:id/revoke', { schema: { tags: ['access'], summary: 'API-Schlüssel widerrufen', params: idParam, body: z.object({}).optional(), response: { 200: apiToken } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'api', 'write');
    requirePerson(actor);
    const res = await db.transaction().execute(async (tx) => {
      const r = await tx.updateTable('api_token').set({ revoked_at: new Date() }).where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('revoked_at', 'is', null).executeTakeFirst();
      if (Number(r.numUpdatedRows) > 0) await audit(tx, actor.organizationId, actor, { action: 'api_token.revoked', entityType: 'api_token', entityId: req.params.id });
      return r;
    });
    const t = (await tokenDto(actor)).find((x) => x.id === req.params.id);
    if (!t || (Number(res.numUpdatedRows) === 0 && !t.revoked)) throw notFound('API-Schlüssel');
    return t;
  });

  // ---------- Audit log ----------

  app.get('/audit-events', { schema: { tags: ['access'], summary: 'Änderungsprotokoll (neueste zuerst)', querystring: auditQuery, response: { 200: z.object({ items: z.array(auditEvent), nextCursor: z.number().nullable() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'audit', 'read');
    let q = db.selectFrom('audit_event').selectAll().where('organization_id', '=', actor.organizationId);
    if (req.query.entityType) q = q.where('entity_type', '=', req.query.entityType);
    if (req.query.entityId) q = q.where('entity_id', '=', req.query.entityId);
    if (req.query.action) q = q.where('action', 'like', `${req.query.action.replace(/[%_\\]/g, '\\$&')}%`);
    if (req.query.cursor) q = q.where('id', '<', req.query.cursor);
    const rows = await q.orderBy('id', 'desc').limit(req.query.limit).execute();
    const hidden = restrictedFields(actor);
    const customKeys = await visibleDiffKeys(db, actor);
    const readable = (r: { action: string; entity_type: string; person_id: string | null }) => [AUDIT_MODULES[r.action] ?? AUDIT_MODULES[r.action.split('.')[0]!] ?? AUDIT_MODULES[r.entity_type], r.person_id ? 'persons' as const : undefined].every((m) => !m || can(actor, m, 'read'));
    return {
      items: rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor_label, action: r.action, entityType: r.entity_type, entityId: r.entity_id, diff: readable(r) ? maskCustom(maskDiff(r.diff, hidden), customKeys) : null })),
      nextCursor: rows.length === req.query.limit ? rows[rows.length - 1]!.id : null,
    };
  });

  // ---------- Overview ----------

  app.get(
    '/overview/counts',
    { schema: { tags: ['system'], summary: 'Wartende Arbeit für Übersicht und Navigation; null, wo der Zugang das Modul nicht lesen darf', response: { 200: overviewCounts } } },
    async (req) => {
      const actor = requireActor(req);
      const org = actor.organizationId;
      const n = (q: { executeTakeFirstOrThrow: () => Promise<{ n: number }> }) => q.executeTakeFirstOrThrow().then((r) => r.n);
      const count = sql<number>`count(*)::int`.as('n');
      const o = await db.selectFrom('organization').select(['street', 'postal_code', 'city', 'email']).where('id', '=', org).executeTakeFirstOrThrow();
      const chair = can(actor, 'council', 'write');
      const today = sql`br_today(${org}::uuid)`;
      const seats = db.selectFrom('mandate').innerJoin('council_term', 'council_term.id', 'mandate.term_id').where('mandate.organization_id', '=', org).where('council_term.active', '=', true)
        .where('mandate.kind', '=', 'member').where(sql<boolean>`${today} <@ daterange(mandate.starts_on, mandate.ends_on, '[]')`);
      const [cases, myTasks, openTasks, council, members, deputy] = await Promise.all([
        can(actor, 'cases', 'read') ? n(db.selectFrom('council_case').select(count).where('organization_id', '=', org).where('closed_on', 'is', null)) : null,
        actor.userId ? n(db.selectFrom('task').select(count).where('organization_id', '=', org).where('assignee_user_id', '=', actor.userId).where('done_at', 'is', null)) : 0,
        n(db.selectFrom('task').select(count).where('organization_id', '=', org).where('done_at', 'is', null)),
        chair ? n(db.selectFrom('council_settings').select(count).where('organization_id', '=', org)) : null,
        chair ? n(seats.select(count)) : null,
        // Two people who can sign in and hold an office: the council is not lost when one of them is away.
        chair ? n(seats.innerJoin('council_office', 'council_office.mandate_id', 'mandate.id').innerJoin('person_account', 'person_account.person_id', 'mandate.person_id').innerJoin('app_user', 'app_user.id', 'person_account.user_id')
          .where('app_user.status', '=', 'active').where(sql<boolean>`${today} <@ daterange(council_office.starts_on, council_office.ends_on, '[]')`).select(count)) : null,
      ]);
      return {
        cases,
        myTasks,
        openTasks,
        // Recommended to everyone who signs in; null while the person put it off (POST /auth/second-factor/postpone).
        setup: {
          mfa: actor.mfa?.enrolled ? true : actor.mfa?.required || actor.mfa?.remind ? false : null,
          orgDetails: !!(o.street && o.postal_code && o.city && o.email),
          council: council === null ? null : council > 0, members: members === null ? null : members > 1, deputy: deputy === null ? null : deputy > 1,
        },
      };
    },
  );
};
