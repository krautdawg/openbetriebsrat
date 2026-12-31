import { hostLang, msg } from '../lang/index.ts';
import { BRAND } from '../../shared/brand.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { audit } from '../audit.ts';
import { config } from '../config.ts';
import { CONSTRAINT_MESSAGES, notFound, Problem } from '../http/problem.ts';
import { buildFullExport } from '../exports/full.ts';
import { mailHtml } from '../mail/html.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { appUrlOf } from '../tenant.ts';
import { lockOrganization, purgeTenant } from '../tenantPurge.ts';
import { erasuresSince, lockErasures } from '../gdpr/service.ts';
import { newInvite, sendInvite } from '../auth/invite.ts';
import { createCouncil } from '../br/council.ts';

const tags = ['operator'];
const hostname = z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, 'Bitte einen Hostnamen wie kunde.example.org angeben.');
const tenant = z.object({ id: z.uuid(), name: z.string(), hostname: z.string().nullable(), persons: z.number(), users: z.number(), createdAt: z.string() });
CONSTRAINT_MESSAGES.organization_hostname_key = 'Dieser Hostname gehört schon einer Organisation.';

/**
 * Operator API for managed hosting (roadmap P2.11): creating organisations and their first admin. Only with MULTI_TENANT=true,
 * authorized by the X-Operator-Token header (not a user session: the operator belongs to no organisation).
 */
export const operatorRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const digest = (t: string) => createHash('sha256').update(t).digest();

  app.addHook('onRequest', async (req) => {
    // The matched route pattern, never the raw URL: /api/v1/%6Fperator/… routes here too (Codex/claude review G16).
    if (!(req.routeOptions.url ?? '').startsWith('/api/v1/operator/')) return;
    if (!config.multiTenant) throw notFound('Seite');
    const given = req.headers['x-operator-token'];
    if (typeof given !== 'string' || !timingSafeEqual(digest(given), digest(config.operatorToken))) throw new Problem(401, 'operator-token', 'Betreiber-Schlüssel fehlt oder stimmt nicht.');
  });

  app.get('/operator/tenants', { schema: { tags, summary: 'Organisationen dieser Installation (Betreiber)', security: [], response: { 200: z.array(tenant) } } }, async () => {
    const rows = await db.selectFrom('organization').select(['id', 'name', 'hostname', 'created_at'])
      .select((eb) => [
        eb.selectFrom('person').select(sql<number>`count(*)::int`.as('n')).whereRef('person.organization_id', '=', 'organization.id').where('person.status', '=', 'active').as('persons'),
        eb.selectFrom('app_user').select(sql<number>`count(*)::int`.as('n')).whereRef('app_user.organization_id', '=', 'organization.id').where('app_user.status', '=', 'active').as('users'),
      ])
      .orderBy('created_at').execute();
    return rows.map((r) => ({ id: r.id, name: r.name, hostname: r.hostname, persons: Number(r.persons ?? 0), users: Number(r.users ?? 0), createdAt: r.created_at.toISOString() }));
  });

  app.post('/operator/tenants', { schema: { tags, summary: 'Organisation anlegen: mit Hostname und erstem Admin, der eine Einladung bekommt (Betreiber)', security: [], body: z.object({ organizationName: z.string().trim().min(1).max(200), hostname, adminName: z.string().trim().min(2).max(120), adminEmail: z.email().max(254) }), response: { 201: z.object({ id: z.uuid(), hostname: z.string(), inviteLink: z.string(), mailed: z.boolean() }) } } }, async (req, reply) => {
    const b = req.body;
    if (await db.selectFrom('organization').select('id').where('hostname', '=', b.hostname).executeTakeFirst()) throw new Problem(409, 'hostname-taken', 'Dieser Hostname gehört schon einer Organisation.');
    const { org, token } = await db.transaction().execute(async (tx) => {
      const { org, user } = await createCouncil(tx, { name: b.organizationName, isDemo: false, hostname: b.hostname, admin: { email: b.adminEmail, name: b.adminName, passwordHash: null } });
      const { inviteToken: token } = await newInvite(tx, user.id);
      await audit(tx, org.id, null, { action: 'organization.provisioned', entityType: 'organization', entityId: org.id, diff: { hostname: [null, b.hostname] } });
      return { org, token };
    });
    const inviteLink = `${appUrlOf(org)}/einladung#${token}`;
    const mailed = await sendInvite(db, org.id, { email: b.adminEmail, name: b.adminName }, token, hostLang(b.hostname));
    reply.status(201);
    return { id: org.id, hostname: b.hostname, inviteLink, mailed };
  });

  app.patch('/operator/tenants/:id', { schema: { tags, summary: 'Hostname oder Namen einer Organisation ändern (Betreiber)', security: [], params: z.object({ id: z.uuid() }), body: z.object({ hostname: hostname.optional(), organizationName: z.string().trim().min(1).max(200).optional() }), response: { 200: tenant.pick({ id: true, name: true, hostname: true }) } } }, async (req) => {
    const b = req.body;
    const r = await db.transaction().execute(async (tx) => {
      const before = await tx.selectFrom('organization').select(['hostname', 'name']).where('id', '=', req.params.id).forUpdate().executeTakeFirst();
      if (!before) throw notFound('Organisation');
      const r = await tx.updateTable('organization').set({ ...(b.hostname ? { hostname: b.hostname } : {}), ...(b.organizationName ? { name: b.organizationName } : {}), updated_at: new Date() }).where('id', '=', req.params.id).returning(['id', 'name', 'hostname']).executeTakeFirstOrThrow();
      // The real before-values, and only fields that changed: the log must tell where a host name pointed before.
      const diff: Record<string, [string | null, string | null]> = {};
      if (before.hostname !== r.hostname) diff.hostname = [before.hostname, r.hostname];
      if (before.name !== r.name) diff.name = [before.name, r.name];
      await audit(tx, r.id, null, { action: 'organization.operator_updated', entityType: 'organization', entityId: r.id, diff });
      return r;
    });
    return r;
  });

  // ---------- An organisation leaves (AVV section 6): hand over the export, then delete everything ----------

  app.get('/operator/tenants/:id/export.zip', { schema: { tags, summary: 'Gesamtexport einer Organisation zur Übergabe (Betreiber)', security: [], params: z.object({ id: z.uuid() }) } }, async (req, reply) => {
    if (!config.operatorContentExport) return reply.callNotFound();
    const o = await db.selectFrom('organization').select(['id', 'hostname']).where('id', '=', req.params.id).executeTakeFirst();
    if (!o) throw notFound('Organisation');
    const { file, manifest } = await buildFullExport(db, o.id);
    // A deletion that committed before the export's snapshot leaves a valid but empty archive: refuse it.
    if (manifest.counts.organization !== 1) throw notFound('Organisation');
    // Checked and recorded in one transaction under the organisation and erasure locks (Codex review G18): a purge or an
    // erasure either committed before (the organisation is gone, or the count moved: refused) or waits until the export is
    // recorded, so no archive leaves with data deleted before it was handed over.
    await db.transaction().execute(async (tx) => {
      await lockOrganization(tx, o.id);
      await lockErasures(tx, o.id);
      if (!(await tx.selectFrom('organization').select('id').where('id', '=', o.id).executeTakeFirst())) throw notFound('Organisation');
      if (await erasuresSince(tx, o.id, manifest.counts.erasure_log ?? 0)) throw new Problem(409, 'erased-meanwhile', 'Während des Exports wurden Daten gelöscht.', 'Rufe den Export noch einmal ab.');
      await tx.insertInto('operator_event').values({ action: 'tenant.exported', organization_id: o.id, hostname: o.hostname, detail: JSON.stringify({ sha256: createHash('sha256').update(file).digest('hex'), bytes: file.length }) }).execute();
      // The council sees it in its own log, and its chair hears of it.
      await audit(tx, o.id, null, { action: 'organization.operator_exported', entityType: 'organization', entityId: o.id });
    });
    const chairs = await db.selectFrom('app_user as u').innerJoin('role_grant as g', 'g.user_id', 'u.id').innerJoin('role as r', 'r.id', 'g.role_id').select(['u.name', 'u.email', 'u.ui_language']).distinct()
      .where('u.organization_id', '=', o.id).where('u.status', '=', 'active').where('r.builtin_key', '=', 'admin').execute();
    const org = await db.selectFrom('organization').selectAll().where('id', '=', o.id).executeTakeFirstOrThrow(), sender = senderOf(org);
    for (const c of chairs) {
      const lang = c.ui_language ?? 'de', subject = msg(lang, 'mail.operator_export.subject'), text = msg(lang, 'mail.operator_export.body', { name: c.name, organisation: org.name });
      await mailer().sendMail({ from: { name: sender.name, address: sender.address }, to: c.email, subject, text, html: mailHtml({ lang, subject, text, base: appUrlOf(org) }) }).catch((err: unknown) => req.log.error({ err }, 'mail about operator export failed'));
    }
    req.log.warn({ organizationId: o.id }, 'operator downloaded full export');
    // The whole organisation in clear text: no cache may keep it (the operator token is not a standard auth header).
    return reply.header('cache-control', 'private, no-store').header('content-type', 'application/zip').header('content-disposition', `attachment; filename="${BRAND.shortName.toLowerCase()}-${o.hostname ?? o.id}.zip"`).send(file);
  });

  app.delete('/operator/tenants/:id', { schema: { tags, summary: 'Organisation mit allen Daten endgültig löschen; zur Bestätigung den Hostnamen angeben (Betreiber)', security: [], params: z.object({ id: z.uuid() }), body: z.object({ confirmHostname: z.string().trim().toLowerCase() }), response: { 200: z.object({ deleted: z.record(z.string(), z.number()) }) } } }, async (req) => {
    const deleted = await purgeTenant(db, req.params.id, req.body.confirmHostname);
    // The organisation's own audit log is gone with it; operator_event and the server log keep the fact.
    req.log.warn({ organizationId: req.params.id, deleted }, 'operator deleted organisation');
    return { deleted };
  });
};
