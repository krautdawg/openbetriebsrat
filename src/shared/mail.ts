import { customText } from './customFields.ts';

/** Placeholders a mail may use. Values come from the recipient; nothing else is reachable (no code, no paths). */
export const PLACEHOLDERS = {
  vorname: 'Vorname',
  nachname: 'Nachname',
  name: 'Vollständiger Name',
  organisation: 'Name der Organisation',
  link: 'Link (nur bei Mails der App)',
  tag: 'Tag der Sitzung',
  uhrzeit: 'Beginn der Sitzung',
  ort: 'Ort der Sitzung',
  punkte: 'Tagesordnung mit neutralen Titeln',
  anlass: 'Einladung oder Ergänzung',
  nummer: 'Nummer des Vorgangs',
  paragraf: 'Paragraf des Vorgangs',
  frist: 'Letzter Tag oder was noch fehlt',
  lage: 'Anlass der Erinnerung',
} as const;
/** Fixed placeholders plus `custom.<key>` for the organisation's own (non-sensitive) fields. */
export type PlaceholderValues = Partial<Record<keyof typeof PLACEHOLDERS, string>> & { [custom: `custom.${string}`]: string };

/** Replaces {{vorname}}, {{custom.trikotgroesse}} etc.; unknown placeholders stay visible so the author notices them in the preview. */
export function fill(template: string, values: PlaceholderValues) {
  return template.replace(/\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/g, (all, key: string) => (key in values ? (values[key as keyof PlaceholderValues] ?? '') : all));
}

/** An internet or mail address inside a name: mail programs make a link of it. "Dr. Beispiel" has a space after the dot. */
export const ADDRESS_IN_NAME = /[/@]|[\p{L}\d]\.\p{L}{2,}/u;
/** The same text without the recipient's name: "Hallo {{name}}," becomes "Hallo,". */
export const withoutName = (template: string) => template.replace(/ ?\{\{\s*(?:name|vorname|nachname)\s*\}\}/g, '');

/** `custom.<key>` values of one person for mail placeholders; sensitive fields are never offered. */
export function customPlaceholders(fields: { id: string; key: string; type: Parameters<typeof customText>[0]; sensitive: boolean }[], custom: Record<string, unknown> | null) {
  const out: Record<`custom.${string}`, string> = {};
  for (const f of fields) if (!f.sensitive) out[`custom.${f.key}`] = customText(f.type, custom?.[f.id]);
  return out;
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Trailing punctuation and an escaped ">" belong to the sentence, not the link.
const link = (url: string) => {
  const m = url.match(/^(.*?)((?:[.,;:!?)]|&gt;)*)$/)!;
  return `<a href="${m[1]}">${m[1]}</a>${m[2]}`;
};

/** Plain text as safe HTML: line breaks and links. */
export const linked = (text: string) => escapeHtml(text).replace(/\n/g, '<br>').replace(/https?:\/\/[^\s<]+/g, link);

export type SystemTemplateKey = 'invitation' | 'password_reset' | 'meeting_invitation' | 'meeting_cancelled' | 'meeting_reply_no' | 'case_new' | 'case_due';
export const SYSTEM_TEMPLATES: Record<SystemTemplateKey, { name: string; subject: string; body: string }> = {
  invitation: {
    name: 'Einladung für einen Zugang',
    subject: 'Dein Zugang zu {{organisation}}',
    body: 'Hallo {{name}},\n\nfür Dich ist ein Zugang zu {{organisation}} eingerichtet. Leg jetzt Dein Passwort fest; der Link gilt 7 Tage.\n\nPasswort festlegen: {{link}}\n\nViele Grüße\n{{organisation}}',
  },
  password_reset: {
    name: 'Passwort zurücksetzen',
    subject: 'Neues Passwort für {{organisation}}',
    body: 'Hallo {{name}},\n\njemand hat ein neues Passwort für Deinen Zugang zu {{organisation}} angefordert. Leg es jetzt fest; der Link gilt 60 Minuten und nur einmal.\n\nNeues Passwort festlegen: {{link}}\n\nWenn Du das nicht warst, ignoriere diese E-Mail; Dein Passwort bleibt dann unverändert.\n\nViele Grüße\n{{organisation}}',
  },
  meeting_invitation: {
    name: 'Einladung zur Sitzung',
    subject: '{{anlass}}: Betriebsratssitzung am {{tag}}',
    body: 'Hallo {{name}},\n\ndie Sitzung beginnt am {{tag}} um {{uhrzeit}} Uhr. Ort: {{ort}}.\n\nTagesordnung:\n{{punkte}}\n\nBitte sag bald zu oder ab. Wenn Du verhindert bist, wird ein Ersatzmitglied geladen. Unterlagen und Einzelheiten stehen nur in der App.\n\nZur Sitzung: {{link}}\n\n{{organisation}}',
  },
  meeting_cancelled: {
    name: 'Absage einer Sitzung',
    subject: 'Abgesagt: Betriebsratssitzung am {{tag}}',
    body: 'Hallo {{name}},\n\ndie Sitzung am {{tag}} um {{uhrzeit}} Uhr fällt aus. Der Grund steht in der App. Zu einem neuen Termin kommt eine eigene Einladung.\n\nZur Sitzung: {{link}}\n\n{{organisation}}',
  },
  meeting_reply_no: {
    name: 'Absage eines Mitglieds',
    subject: 'Absage zur Sitzung am {{tag}}: Ersatz laden',
    body: 'Hallo {{name}},\n\nfür die Sitzung am {{tag}} um {{uhrzeit}} Uhr hat jemand abgesagt. Lade ein Ersatzmitglied oder trag ein, warum keines zu laden ist. Wer abgesagt hat und wer an der Reihe ist, steht in der App.\n\nZur Sitzung: {{link}}\n\n{{organisation}}',
  },
  case_new: {
    name: 'Neue Anfrage des Arbeitgebers',
    subject: 'Neu: Vorgang {{nummer}} ({{paragraf}})',
    body: 'Hallo {{name}},\n\nder Arbeitgeber hat etwas vorgelegt: Vorgang {{nummer}} ({{paragraf}}). {{frist}}\n\nWorum es geht, steht nur in der App.\n\nVorgang öffnen: {{link}}\n\nDiese Nachricht geht an Vorsitz, Stellvertretung und das zuständige Mitglied. Der Tag ist aus Euren Angaben berechnet.\n\n{{organisation}}',
  },
  case_due: {
    name: 'Erinnerung an eine Frist',
    subject: '{{lage}}: Vorgang {{nummer}} ({{paragraf}})',
    body: 'Hallo {{name}},\n\nzu Vorgang {{nummer}} ({{paragraf}}) ist kein Zugang einer Antwort beim Arbeitgeber eingetragen. {{frist}}\n\nVorgang öffnen: {{link}}\n\nDiese Erinnerung geht an Vorsitz, Stellvertretung und das zuständige Mitglied. Der Tag ist aus Euren Angaben berechnet.\n\n{{organisation}}',
  },
};
