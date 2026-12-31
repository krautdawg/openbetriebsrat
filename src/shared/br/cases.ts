import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { attachment, CASE_KINDS, type CaseKind, CLOSED_AS, COVERS, cursor, day, DOCUMENTS_STATES, id, KINDS_102, KINDS_99, LANDS, limit, line, optLine, personRef, PROOFS, queryBool, RECEIVERS, REPLY_KINDS, type ReplyKind, time } from './common.ts';
import { GROUPS, MISSING, PERIOD_KEYS, STATES, STEP_KEYS } from './deadline.ts';
import type { HolidayKey } from './holidays.ts';

const answerWord = z.object({
  word: z.enum(['yes', 'no', 'nothing']), voice: z.enum(['silent', 'own']), level: z.number().min(0).max(1).nullable(),
  days: z.object({ gone: z.number(), total: z.number() }).nullable(), lastDay: z.string().nullable(), missing: z.enum(MISSING).nullable(),
});
/** One period with its calculation (deadline.ts) as it stands today. */
export const casePeriod = z.object({
  key: z.enum(PERIOD_KEYS), missing: z.array(z.enum(MISSING)), startedOn: z.string().nullable(), plainEndsOn: z.string().nullable(), endsOn: z.string().nullable(), actBy: z.string().nullable(), targetOn: z.string().nullable(),
  atOnce: z.boolean(), lateReceipt: z.boolean(),
  steps: z.array(z.object({ key: z.enum(STEP_KEYS), day: z.string(), rule: z.string().optional(), holiday: (z.string() as z.ZodType<HolidayKey>).optional() })),
  state: z.enum(STATES), answeredOn: z.string().nullable(), /** the answer came on the last day without a time or after office hours; missing in calculations frozen earlier */ officeHours: z.boolean().default(false), word: answerWord.nullable(),
});
export type CasePeriod = z.infer<typeof casePeriod>;

/** The one thing to do next, in this order (design section 6). */
export const NEXT_STEPS = ['complete_facts', 'ask_documents', 'dispute_urgency', 'put_on_agenda', 'record_resolution', 'write_reply', 'enter_delivery', 'close', 'none'] as const;
export type NextStep = (typeof NEXT_STEPS)[number];

/** A row of a list: initials, never the name. */
export const caseRow = z.object({
  id, number: z.string(), kind: z.enum(CASE_KINDS), receivedOn: z.string().nullable(), initials: z.string().nullable(), periods: z.array(casePeriod), group: z.enum(GROUPS), nextStep: z.enum(NEXT_STEPS),
  /** the urgency of a provisional measure is not disputed yet, § 100 (2) */
  urgencyOpen: z.boolean(),
  meeting: z.object({ id, heldOn: z.string() }).nullable(), closedOn: z.string().nullable(), closedAs: z.enum(CLOSED_AS).nullable(),
});
export type CaseRow = z.infer<typeof caseRow>;
export const caseQuery = z.object({ group: z.enum(GROUPS).optional(), kind: z.enum(CASE_KINDS).optional(), open: queryBool.optional(), cursor, limit });
export const caseSearch = z.object({ name: line(120, 2) });

const facts = z.object({
  kind: z.enum(CASE_KINDS),
  person: personRef.nullable(),
  department: optLine(120), effectiveOn: day.nullable(),
  receivedOn: day.nullable(), receivedAt: time.nullable(), receivedBy: z.enum(RECEIVERS).nullable(), chairPrevented: z.boolean().nullable(), /** another member, or the deputy beside the chair: could they take it for the council? */ receiverEntitled: z.boolean().nullable(), reachedChairOn: day.nullable(),
  documents: z.enum(DOCUMENTS_STATES), documentsNote: optLine(2000),
  dueOn: day.nullable(), dueSetBy: optLine(120),
  affectedMandateId: id.nullable(), responsibleMandateId: id.nullable(), note: optLine(5000),
});
/** Everything but the kind may be missing; what is missing is asked for on the page of the case. */
export const caseInput = patchOf(facts).required({ kind: true });
export type CaseInput = z.infer<typeof caseInput>;
export const casePatch = patchOf(facts.extend({
  completedOn: day.nullable(), provisionalOn: day.nullable(), extendedTo: day.nullable(), extendedOn: day.nullable(), extensionNote: optLine(300),
  /** a closed case accepts only these two */
  dismissedOn: day.nullable(), holdReason: optLine(300),
}));
export type CasePatch = z.infer<typeof casePatch>;
export const caseClose = z.object({ as: z.enum(CLOSED_AS), reason: optLine(500).optional() });
export const reasonBody = z.object({ reason: line(300, 3) });

/**
 * The grounds in the words of the statute, by number, as they go into the letter; so they stay German in both languages.
 * Read on 29 December 2026: https://www.gesetze-im-internet.de/betrvg/__99.html and __102.html
 */
export const GROUNDS_99 = [
  'die personelle Maßnahme gegen ein Gesetz, eine Verordnung, eine Unfallverhütungsvorschrift oder gegen eine Bestimmung in einem Tarifvertrag oder in einer Betriebsvereinbarung oder gegen eine gerichtliche Entscheidung oder eine behördliche Anordnung verstoßen würde',
  'die personelle Maßnahme gegen eine Richtlinie nach § 95 verstoßen würde',
  'die durch Tatsachen begründete Besorgnis besteht, dass infolge der personellen Maßnahme im Betrieb beschäftigte Arbeitnehmer gekündigt werden oder sonstige Nachteile erleiden, ohne dass dies aus betrieblichen oder persönlichen Gründen gerechtfertigt ist; als Nachteil gilt bei unbefristeter Einstellung auch die Nichtberücksichtigung eines gleich geeigneten befristet Beschäftigten',
  'der betroffene Arbeitnehmer durch die personelle Maßnahme benachteiligt wird, ohne dass dies aus betrieblichen oder in der Person des Arbeitnehmers liegenden Gründen gerechtfertigt ist',
  'eine nach § 93 erforderliche Ausschreibung im Betrieb unterblieben ist',
  'die durch Tatsachen begründete Besorgnis besteht, dass der für die personelle Maßnahme in Aussicht genommene Bewerber oder Arbeitnehmer den Betriebsfrieden durch gesetzwidriges Verhalten oder durch grobe Verletzung der in § 75 Abs. 1 enthaltenen Grundsätze, insbesondere durch rassistische oder fremdenfeindliche Betätigung, stören werde',
] as const;
export const GROUNDS_102 = [
  'der Arbeitgeber bei der Auswahl des zu kündigenden Arbeitnehmers soziale Gesichtspunkte nicht oder nicht ausreichend berücksichtigt hat',
  'die Kündigung gegen eine Richtlinie nach § 95 verstößt',
  'der zu kündigende Arbeitnehmer an einem anderen Arbeitsplatz im selben Betrieb oder in einem anderen Betrieb des Unternehmens weiterbeschäftigt werden kann',
  'die Weiterbeschäftigung des Arbeitnehmers nach zumutbaren Umschulungs- oder Fortbildungsmaßnahmen möglich ist',
  'eine Weiterbeschäftigung des Arbeitnehmers unter geänderten Vertragsbedingungen möglich ist und der Arbeitnehmer sein Einverständnis hiermit erklärt hat',
] as const;
const among = (list: readonly CaseKind[], k: CaseKind) => list.includes(k);
/** The grounds a reply has to name, or none. */
export const groundsFor = (kind: CaseKind, reply: ReplyKind): readonly string[] => (reply === 'refuse' && among(KINDS_99, kind) ? GROUNDS_99 : reply === 'objection' ? GROUNDS_102 : []);
/** Which answers a kind of request knows; the table refuses the others (br_reply_guard). */
export const repliesFor = (kind: CaseKind, provisional: boolean): ReplyKind[] =>
  among(KINDS_99, kind) ? ['refuse', 'consent', 'no_statement', ...(provisional ? ['dispute_urgency' as const] : []), 'ask_documents']
    : kind === 'dismissal_unknown' ? ['concerns', 'ask_documents']
      : kind === 'dismissal_extraordinary' ? ['concerns', 'consent', 'no_statement', 'ask_documents']
        : among(KINDS_102, kind) ? ['objection', 'concerns', 'consent', 'no_statement', 'ask_documents']
          : kind === 'protected_person' ? ['refuse', 'consent', 'no_statement', 'ask_documents']
            : ['statement', 'consent', 'refuse', 'no_statement', 'ask_documents'];

/** Grounds are the numbers of § 99 (2) or § 102 (3) BetrVG. */
export const replyInput = z.object({
  kind: z.enum(REPLY_KINDS), covers: z.enum(COVERS).default('all'), resolutionId: id.nullish(), grounds: z.array(z.number().int().min(1).max(6)).max(6).default([]),
  reasons: optLine(20_000).optional(), addressedTo: optLine(200).optional(), writtenOn: day.optional(),
});
export const replyPatch = patchOf(replyInput);
export const deliveryInput = z.object({ deliveredOn: day, deliveredAt: time.nullish(), deliveredTo: line(160, 2), proof: z.enum(PROOFS), proofNote: optLine(300).optional() });
export const reply = z.object({
  id, kind: z.enum(REPLY_KINDS), covers: z.enum(COVERS), addressedTo: z.string().nullable(), resolutionId: id.nullable(), grounds: z.array(z.number()), reasons: z.string().nullable(), writtenOn: z.string(),
  delivery: z.object({ on: z.string(), at: z.string().nullable(), to: z.string(), proof: z.enum(PROOFS), note: z.string().nullable() }).nullable(),
  voided: z.object({ at: z.string(), reason: z.string() }).nullable(), imported: z.boolean(), files: z.array(attachment), version: z.string(),
});
export type Reply = z.infer<typeof reply>;

export const caseDetail = caseRow.extend({
  person: z.object({ id, name: z.string() }).nullable(),
  department: z.string().nullable(), effectiveOn: z.string().nullable(),
  receivedAt: z.string().nullable(), receivedBy: z.enum(RECEIVERS).nullable(), chairPrevented: z.boolean().nullable(), receiverEntitled: z.boolean().nullable(), reachedChairOn: z.string().nullable(),
  documents: z.enum(DOCUMENTS_STATES), documentsNote: z.string().nullable(), completedOn: z.string().nullable(), provisionalOn: z.string().nullable(),
  extendedTo: z.string().nullable(), extendedOn: z.string().nullable(), extensionNote: z.string().nullable(), dueOn: z.string().nullable(), dueSetBy: z.string().nullable(),
  affectedMandateId: id.nullable(), responsibleMandateId: id.nullable(), note: z.string().nullable(),
  closedReason: z.string().nullable(), dismissedOn: z.string().nullable(), holdReason: z.string().nullable(), reviewOn: z.string().nullable(), erased: z.boolean(), imported: z.boolean(),
  /** a company of twenty voters and fewer: § 99 may not apply, said and never refused */
  smallCompany: z.boolean(),
  items: z.array(z.object({ id, meetingId: id, heldOn: z.string(), position: z.number(), title: z.string() })),
  resolutions: z.array(z.object({ id, number: z.string(), heldOn: z.string(), adopted: z.boolean(), suspendedOn: z.string().nullable(), /** § 35: the resolution rests until this day, the periods keep running */ restsUntil: z.string().nullable(), replaced: z.boolean() })),
  replies: z.array(reply), files: z.array(attachment),
  /** who opened the case last, newest first */
  readers: z.array(z.object({ name: z.string(), at: z.string() })),
  /** today by the council's calendar */
  today: z.string(),
  /** the state whose holidays the periods were counted with */
  land: z.enum(LANDS),
  version: z.string(),
});
export type CaseDetail = z.infer<typeof caseDetail>;

export const caseAgenda = z.union([z.object({ meetingId: id }).strict(), z.object({ meeting: z.object({ heldOn: day, startsAt: time, place: line(200) }) }).strict()]);
export const caseAgendaAnswer = z.object({ itemId: id, meetingId: id, /** the meeting lies after the target day */ afterTarget: z.boolean() });
export type CaseAgendaAnswer = z.infer<typeof caseAgendaAnswer>;
export const caseFileQuery = z.object({ kind: z.enum(['request', 'extension']).default('request'), employerSecret: queryBool.default(false) });

/** Facts without a name; nothing is stored. State and holidays default to the council's own. */
export const calculationQuery = z.object({
  kind: z.enum(CASE_KINDS), receivedOn: day.optional(), receivedAt: time.optional(), receivedBy: z.enum(RECEIVERS).optional(), chairPrevented: queryBool.optional(), receiverEntitled: queryBool.optional(), reachedChairOn: day.optional(),
  documents: z.enum(DOCUMENTS_STATES).optional(), completedOn: day.optional(), askedOn: day.optional(), extendedTo: day.optional(), extendedOn: day.optional(), dueOn: day.optional(), land: z.enum(LANDS).optional(),
});
export const calculation = z.object({ land: z.enum(LANDS), today: z.string(), holidaysReadOn: z.string(), holidaySource: z.string(), periods: z.array(casePeriod.omit({ answeredOn: true, officeHours: true, word: true })) });
export const statuteReference = z.object({ kinds: z.array(z.enum(CASE_KINDS)), paragraph: z.string(), period: z.string(), days: z.number().nullable(), url: z.string(), readOn: z.string() });
