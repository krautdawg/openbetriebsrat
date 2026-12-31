import { z } from 'zod';
import { date } from '../persons.ts';

/** Value lists of the migrations 1000 to 1002, one source for tables, API schemas and labels. */
export const LANDS = ['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] as const;
export type Land = (typeof LANDS)[number];
/** Holidays that hold only in parts of a state, ticked by the council. */
export const LOCAL_HOLIDAYS = ['corpus_christi', 'assumption', 'augsburg'] as const;
export type LocalHoliday = (typeof LOCAL_HOLIDAYS)[number];
export const HOSTING_SHAPES = ['employer', 'council', 'host'] as const;
export type HostingShape = (typeof HOSTING_SHAPES)[number];
export const ELECTIONS = ['lists', 'persons'] as const;
export type Election = (typeof ELECTIONS)[number];
export const MANDATE_KINDS = ['member', 'substitute', 'sbv', 'jav', 'office'] as const;
export type MandateKind = (typeof MANDATE_KINDS)[number];
export const GENDERS = ['f', 'm', 'x'] as const;
export type Gender = (typeof GENDERS)[number];
export const OFFICES = ['chair', 'deputy'] as const;
export type Office = (typeof OFFICES)[number];
export const ABSENCE_REASONS = ['leave', 'other'] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

/** § 99 BetrVG, § 102, § 103, everything else. */
export const KINDS_99 = ['hiring', 'grading', 'regrading', 'transfer'] as const;
export const KINDS_102 = ['dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_run_out', 'dismissal_both', 'dismissal_unknown'] as const;
export const CASE_KINDS = [...KINDS_99, ...KINDS_102, 'protected_person', 'other'] as const;
export type CaseKind = (typeof CASE_KINDS)[number];
export const RECEIVERS = ['chair', 'deputy', 'other'] as const;
export type Receiver = (typeof RECEIVERS)[number];
export const DOCUMENTS_STATES = ['complete', 'incomplete', 'unknown'] as const;
export type DocumentsState = (typeof DOCUMENTS_STATES)[number];
export const CLOSED_AS = ['answered', 'no_statement', 'withdrawn', 'passed'] as const;
export type ClosedAs = (typeof CLOSED_AS)[number];
export const REPLY_KINDS = ['refuse', 'consent', 'concerns', 'objection', 'statement', 'no_statement', 'dispute_urgency', 'ask_documents'] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
export const COVERS = ['all', 'week', 'three_days'] as const;
export type Covers = (typeof COVERS)[number];
export const PROOFS = ['receipt_signed', 'email_answer', 'witness', 'other'] as const;
export type Proof = (typeof PROOFS)[number];

export const MEETING_KINDS = ['regular', 'extra'] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number];
export const GOALS = ['information', 'discussion', 'resolution'] as const;
export type Goal = (typeof GOALS)[number];
export const MAJORITIES = ['simple', 'all_members', 'three_quarters'] as const;
export type Majority = (typeof MAJORITIES)[number];
export const PARTICIPANT_ROLES = ['member', 'stand_in', 'guest'] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
export const GUEST_KINDS = ['sbv', 'jav', 'union', 'employer', 'expert', 'other'] as const;
export type GuestKind = (typeof GUEST_KINDS)[number];
export const STAND_IN_RULES = ['next_on_list', 'by_votes', 'by_hand'] as const;
export type StandInRule = (typeof STAND_IN_RULES)[number];
export const REPLY_REASONS = ['leave', 'other', 'not_prevented'] as const;
export type ReplyReason = (typeof REPLY_REASONS)[number];
export const ITEM_ABSENCE_REASONS = ['late', 'left', 'affected'] as const;
export type ItemAbsenceReason = (typeof ITEM_ABSENCE_REASONS)[number];
export const MINUTES_NOTE_KINDS = ['objection', 'addendum'] as const;
export type MinutesNoteKind = (typeof MINUTES_NOTE_KINDS)[number];
export const ATTACHMENT_KINDS = ['request', 'proof', 'extension', 'paper', 'signed_minutes'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export const IMPORT_LAYOUTS = ['council', 'cases', 'resolutions'] as const;
export type ImportLayout = (typeof IMPORT_LAYOUTS)[number];
export const IMPORT_STATUSES = ['preview', 'committed', 'undone'] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

/** Field schemas every lane uses, with one wording for the same mistake. */
export const id = z.uuid();
export const idParam = z.object({ id });
export const fileParam = z.object({ id, fileId: id });
export const day = date;
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Bitte eine Uhrzeit im Format HH:MM angeben.');
export const line = (max: number, min = 1) => z.string().trim().min(min, `Mindestens ${min} Zeichen.`).max(max, `Höchstens ${max} Zeichen.`);
/** Optional text: empty and only spaces become null. */
export const optLine = (max: number) => z.string().trim().max(max, `Höchstens ${max} Zeichen.`).nullable().transform((v) => v || null);
export const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true');
export const cursor = z.string().max(200).optional();
export const limit = z.coerce.number().int().min(1).max(200).default(50);
/** One page of a list; `next` goes back as `cursor`, null = the end. */
export const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), next: z.string().nullable() });
/** An existing person or a new one, for `findOrCreatePerson`. */
export const personRef = z.union([z.object({ id }).strict(), z.object({ lastName: line(80), firstName: optLine(80).optional() }).strict()]);
export type PersonRef = z.infer<typeof personRef>;
/** A stored file of a case, a letter, an agenda item or signed minutes. */
export const attachment = z.object({ id, kind: z.enum(ATTACHMENT_KINDS), fileName: z.string(), mimeType: z.string(), sizeBytes: z.number(), employerSecret: z.boolean(), forGuests: z.boolean(), createdAt: z.string() });
export type Attachment = z.infer<typeof attachment>;

/** "2027/016": numbers of cases and resolutions as people write them. */
export const numberText = (year: number, no: number) => `${year}/${String(no).padStart(3, '0')}`;
