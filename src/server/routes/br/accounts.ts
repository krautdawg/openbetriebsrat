import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { idParam } from '../../../shared/br/common.ts';
import { accountInput, accountInvitation } from '../../../shared/br/council.ts';
import { audit } from '../../audit.ts';
import { newInvite, sendInvite } from '../../auth/invite.ts';
import { requireActor } from '../../auth/session.ts';
import { lockCouncil } from '../../br/council.ts';
import { Problem } from '../../http/problem.ts';
import { assertCanAdd } from '../../limits.ts';
import { appUrlFor } from '../../tenant.ts';
import { openMandate } from './council.ts';

const tags = ['council'];

/** Accounts of the council, always for somebody with a mandate. */
export const accountRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.post('/mandates/:id/account', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Zugang für ein Mandat anlegen und einladen (der Link wird nur einmal gezeigt)', params: idParam, body: accountInput, response: { 201: accountInvitation } } }, async (req, reply) => {
    const actor = requireActor(req), { email, lang } = req.body, org = actor.organizationId;
    const { name, invite } = await db.transaction().execute(async (tx) => {
      await lockCouncil(tx, org);
      const m = await openMandate(tx, actor, req.params.id);
      const p = await tx.selectFrom('person').select(['first_name', 'last_name']).where('id', '=', m.person_id).executeTakeFirstOrThrow();
      const known = await tx.selectFrom('person_account as a').innerJoin('app_user as u', 'u.id', 'a.user_id').select(['u.id', 'u.password_hash', 'u.status']).where('a.person_id', '=', m.person_id).executeTakeFirst();
      // An invitation is not a password reset. Before the first sign-in it can go out again, also to another address.
      if (known && (known.password_hash || known.status !== 'active')) throw new Problem(409, 'already-active', 'Der Zugang ist schon eingerichtet.', 'Sperren und entsperren geht unter Einstellungen → Zugänge.');
      await assertCanAdd(tx, org, 'invitation');
      const name = [p.first_name, p.last_name].filter(Boolean).join(' ');
      let userId = known?.id;
      if (userId) await tx.updateTable('app_user').set({ email, ui_language: lang }).where('id', '=', userId).execute();
      else {
        userId = (await tx.insertInto('app_user').values({ organization_id: org, email, name, password_hash: null, ui_language: lang }).returning('id').executeTakeFirstOrThrow()).id;
        await tx.insertInto('person_account').values({ organization_id: org, person_id: m.person_id, user_id: userId }).execute();
      }
      const invite = await newInvite(tx, userId);
      await audit(tx, org, actor, { action: known ? 'user.invited' : 'user.created', entityType: 'app_user', entityId: userId, personId: m.person_id });
      return { name, invite };
    });
    // After the commit: the link in the mail has to work.
    const mailed = await sendInvite(db, org, { email, name }, invite.inviteToken, lang);
    return reply.code(201).send({ inviteLink: `${await appUrlFor(db, org)}/einladung#${invite.inviteToken}`, expiresAt: invite.expiresAt, mailed });
  });
};
