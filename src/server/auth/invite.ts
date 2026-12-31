import { randomBytes } from 'node:crypto';
import type { UiLang } from '../../shared/lang.ts';
import type { Db } from '../db.ts';
import { sendSystemMail } from '../mail/system.ts';
import { appUrlFor } from '../tenant.ts';
import { sha256 } from './session.ts';

const INVITE_DAYS = 7;

/** A new invitation link for an account without a password; the old one stops working. */
export async function newInvite(tx: Db, userId: string) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await tx.updateTable('app_user').set({ invite_token_hash: sha256(token), invite_expires_at: expiresAt, updated_at: new Date() }).where('id', '=', userId).execute();
  return { inviteToken: token, expiresAt: expiresAt.toISOString() };
}

/** Mails the invitation link; false when no mail server works, then the person who invites passes the shown link on by hand. */
export async function sendInvite(db: Db, organizationId: string, to: { email: string; name: string }, token: string, lang: UiLang) {
  return sendSystemMail(db, organizationId, 'invitation', to.email, { name: to.name, vorname: to.name.split(' ')[0], link: `${await appUrlFor(db, organizationId)}/einladung#${token}` }, [], lang);
}
