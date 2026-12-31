import { formatDate } from '../../../shared/dates.ts';
import type { MeetingDetail } from '../../../shared/br/meetings.ts';
import { type LetterSender, renderLetter } from '../letter.ts';

const GOAL = { information: 'Information', discussion: 'Beratung', resolution: 'Beschluss' } as const;
const weekday = (day: string) => new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** The invitation on paper for people without e-mail: day, time, place and neutral titles. */
export async function renderInvitation(v: { council: LetterSender; meeting: MeetingDetail; demo: boolean }): Promise<Buffer> {
  const { council, meeting: m } = v;
  // After the invitation the paper says what the mails said; a new item stands there once its supplement went out.
  const items = m.items.filter((i) => !i.dropped && !i.draft && (!m.invitedAt || i.announced));
  const body = [
    `Die Sitzung beginnt am ${weekday(m.heldOn)}, ${formatDate(m.heldOn)}, um ${m.startsAt} Uhr.\nOrt: ${m.place}`,
    ...(m.remoteUntil ? [`Teilnahme per Video ist möglich. Widersprechen kannst Du bis ${formatDate(m.remoteUntil)}.`] : []),
    ['Tagesordnung', ...items.map((i) => `${i.position}. ${i.title.replaceAll('§ ', '§\u00a0')} (${GOAL[i.goal]})`)].join('\n'),
    'Bitte sag dem Vorsitz bald zu oder ab. Wenn Du verhindert bist, nenn den Grund, dann wird ein Ersatzmitglied geladen (§\u00a029 Abs.\u00a02 BetrVG).',
    'Unterlagen und Einzelheiten zeigt Dir der Vorsitz.',
  ].join('\n\n');
  return renderLetter({
    org: council, recipientLines: ['An die Mitglieder des Betriebsrats', 'und die eingeladenen Gäste'], date: (m.invitedAt ?? new Date().toISOString()).slice(0, 10),
    subject: `Einladung zur Sitzung am ${formatDate(m.heldOn)}`, body, demo: v.demo,
  });
}
