import { z } from 'zod';
import { levelSchema } from './auth.ts';

export const MODULE_LABEL: Record<string, string> = {
  council: 'Gremium',
  meetings: 'Sitzungen',
  cases: 'Personalfälle',
  persons: 'Personen',
  communication: 'Kommunikation',
  documents: 'Unterlagen',
  settings: 'Einstellungen',
  audit: 'Protokoll',
  exports: 'Export',
  api: 'API',
};
export const FIELD_LABEL: Record<string, string> = { note: 'Notizen', birth_date: 'Geburtsdatum', email: 'E-Mail', phone: 'Telefon' };
export const LEVEL_LABEL = { none: 'Kein Zugriff', read: 'Lesen', write: 'Schreiben' } as const;

export const role = z.object({
  id: z.uuid(),
  name: z.string(),
  builtin: z.boolean(),
  permissions: z.record(z.string(), levelSchema),
  restrictedFields: z.array(z.string()),
});
export type Role = z.infer<typeof role>;

export const user = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(['active', 'disabled']),
  invited: z.boolean(),
  lastLoginAt: z.string().nullable(),
  totpEnabled: z.boolean(),
  grants: z.array(z.object({ id: z.uuid(), roleId: z.uuid(), roleName: z.string() })),
});
export type User = z.infer<typeof user>;

export const userPatch = z.object({ name: z.string().trim().min(2).max(120).optional(), status: z.enum(['active', 'disabled']).optional(), /** Always refused: rights follow from the mandate. */ grants: z.unknown().optional() });
export const inviteResult = z.object({ user, inviteToken: z.string(), expiresAt: z.string(), mailed: z.boolean() });

export const effectivePermissions = z.object({
  modules: z.array(z.object({ module: z.string(), level: levelSchema })),
  restrictedFields: z.array(z.string()),
  /** Why, and until which day: an office, a mandate, or the invitation to a meeting. `until` null = open end. */
  reasons: z.array(z.object({ roleName: z.string(), reason: z.enum(['office', 'mandate', 'invitation']), until: z.string().nullable() })),
});

export const apiToken = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  roleId: z.uuid(),
  roleName: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
});
export const apiTokenCreate = z.object({
  name: z.string().trim().min(2).max(80),
  roleId: z.uuid(),
  expiresInDays: z.number().int().min(1).max(365).default(365),
});

export const auditEvent = z.object({ id: z.number(), at: z.string(), actor: z.string(), action: z.string(), entityType: z.string(), entityId: z.string().nullable(), diff: z.unknown() });
export const auditQuery = z.object({
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(60).optional(),
  action: z.string().max(60).optional(),
  cursor: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ACTION_LABEL: Record<string, string> = {
  'organization.setup': 'Betriebsrat angelegt',
  'consent.granted': 'Einwilligung erfasst',
  'consent.withdrawn': 'Einwilligung widerrufen',
  'person.legal_hold': 'Löschsperre gesetzt',
  'person.legal_hold_released': 'Löschsperre aufgehoben',
  'person.anonymised': 'Anonymisiert',
  'person.exported': 'Auskunft erstellt',
  'organization.update': 'Name oder Anschrift geändert',
    'auth.login': 'Angemeldet',
  'auth.login_failed': 'Anmeldung fehlgeschlagen',
  'auth.login_locked': 'Anmeldung gesperrt',
  'auth.invite_accepted': 'Einladung angenommen',
  'person.updated': 'Stammdaten geändert',
  'user.created': 'Zugang angelegt',
  'user.updated': 'Zugang geändert',
  'user.invited': 'Einladung erstellt',
  'api_token.created': 'API-Schlüssel erstellt',
  'api_token.revoked': 'API-Schlüssel widerrufen',
  'auth.totp_enabled': 'Authenticator-App eingerichtet',
  'auth.totp_failed': 'Falscher Bestätigungscode',
  'auth.totp_reset': 'Zweiter Faktor zurückgesetzt',
  'auth.passkey_registered': 'Passkey hinzugefügt',
  'auth.passkey_removed': 'Passkey gelöscht',
  'auth.login_recovery_code': 'Anmeldung per Wiederherstellungscode',
  'auth.step_up': 'Aktion mit zweitem Faktor bestätigt',
  'auth.step_up_recovery_code': 'Aktion mit Wiederherstellungscode bestätigt',
  'auth.step_up_password': 'Aktion mit dem Passwort bestätigt',
  'auth.step_up_oidc': 'Aktion mit neuer Anmeldung beim Organisations-Konto bestätigt',
  'auth.step_up_failed': 'Bestätigung der Aktion abgelehnt',
  'auth.sessions_revoked': 'Alle anderen Sitzungen abgemeldet',
  'auth.login_oidc': 'Angemeldet über das Organisations-Konto',
  'auth.login_oidc_mfa': 'Angemeldet über das Organisations-Konto, zweiter Faktor vom Anbieter',
  'auth.oidc_linked': 'Organisations-Konto verknüpft',
  'auth.oidc_refused': 'Anmeldung über das Organisations-Konto abgelehnt',
  'settings.oidc': 'Anmeldung über das Organisations-Konto geändert',
  'person.created': 'Person angelegt',
  'person.archived': 'Person archiviert',
  'person.unarchived': 'Person wiederhergestellt',
  'person.letter': 'Brief erstellt',
};
