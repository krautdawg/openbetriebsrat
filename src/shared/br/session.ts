import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { casePeriod } from './cases.ts';
import { attachment, CASE_KINDS, cursor, day, GUEST_KINDS, id, ITEM_ABSENCE_REASONS, limit, line, MAJORITIES, MEETING_KINDS, MINUTES_NOTE_KINDS, optLine, time } from './common.ts';

export const sessionInput = z.object({ begunAt: time.optional() });
const mode = z.enum(['room', 'remote']);
const once = (l: { participantId: string }[]) => new Set(l.map((x) => x.participantId)).size === l.length;
const TWICE = 'Eine Person steht doppelt in der Liste.';
/**
 * `fromItemId`: came for this item; `untilItemId`: left after it; null = from the start, to the end. Left out, both stay as
 * they are; once there are votes, somebody who appears or disappears needs them, because every vote is counted again.
 */
export const attendanceInput = z.array(z.object({ participantId: id, present: z.boolean(), mode: mode.nullish(), fromItemId: id.nullish(), untilItemId: id.nullish() })).min(1).max(200).refine(once, TWICE);
/** `note`: why somebody the case names takes part all the same; needed once they are not listed as affected. */
export const itemAbsencesInput = z.object({ absences: z.array(z.object({ participantId: id, reason: z.enum(ITEM_ABSENCE_REASONS) })).max(200).refine(once, TWICE), note: line(500, 3).optional() });
/** Votes on whether to deal with an item that was not in the invitation, and who was there. */
export const admissionInput = z.object({ yes: z.number().int().min(0).max(99), present: z.number().int().min(0).max(99) });
export const itemResultInput = z.object({ text: optLine(20_000).optional(), dropped: z.boolean().optional() });

const count = z.number().int().min(0).max(999);
export const resolutionInput = z.object({
  wording: line(20_000, 3), yes: count, no: count, abstained: count,
  jav: z.object({ present: count, yes: count, no: count, abstained: count }).optional(),
  /** voted again after a suspension */
  confirmsId: id.optional(),
  /** before the week is over: the body that asked for the suspension agrees */
  bodyAgrees: z.boolean().optional(),
});
export const resolutionPatch = patchOf(resolutionInput.omit({ confirmsId: true, bodyAgrees: true }));
export const suspensionInput = z.object({ by: z.enum(['sbv', 'jav']), on: day });
export const resolution = z.object({
  id, number: z.string(), itemId: id.nullable(), meetingId: id.nullable(), heldOn: z.string().nullable(), topic: z.string(), /** null: about a personnel case, and the reader may not open cases */ wording: z.string().nullable(),
  yes: z.number().nullable(), no: z.number().nullable(), abstained: z.number().nullable(), jav: z.object({ present: z.number(), yes: z.number(), no: z.number(), abstained: z.number() }).nullable(),
  /** computed by the database; null for resolutions taken over from a list */
  present: z.number().nullable(), base: z.number().nullable(), majority: z.enum(MAJORITIES).nullable(), adopted: z.boolean().nullable(),
  /** what the list said about votes and result, word for word */
  votesText: z.string().nullable(), resultText: z.string().nullable(), imported: z.boolean(),
  suspension: z.object({ by: z.enum(['sbv', 'jav']), on: z.string(), restsUntil: z.string(), /** last day of the case it belongs to, or the day to act by while a fact is missing; the period goes on */ caseEndsOn: z.string().nullable(), caseActBy: z.string().nullable() }).nullable(),
  confirmsId: id.nullable(), /** voted again within the week, with the consent of the body that asked for it */ bodyAgreed: z.boolean(), replacedById: id.nullable(), version: z.string().nullable(),
});
export type Resolution = z.infer<typeof resolution>;
export const resolutionQuery = z.object({ year: z.coerce.number().int().min(1950).max(2200).optional(), topic: z.string().trim().max(120).optional(), cursor, limit });

/** What the minutes still miss (§ 34 (1) BetrVG, and what a reader needs). The wording is not here: no vote is stored without one. */
export const MINUTES_GAPS = ['leader', 'attendance', 'begun_at', 'ended_at', 'confirmation', 'item_without_result'] as const;
export const SEAT_ROLES = ['chair', 'deputy', 'member', 'stand_in', ...GUEST_KINDS] as const;
export type SeatRole = (typeof SEAT_ROLES)[number];
export const seat = z.object({
  participantId: id, mandateId: id.nullable(), name: z.string(), role: z.enum(SEAT_ROLES), /** name of the member */ standsFor: z.string().nullable(), /** stands in for this item only */ onlyItemId: id.nullable(),
  /** told before the meeting that they cannot come */
  declined: z.boolean(), present: z.boolean().nullable(), mode: mode.nullable(), fromItemId: id.nullable(), untilItemId: id.nullable(),
  confirmation: z.string().nullable(), confirmedAt: z.string().nullable(), own: z.boolean(),
});
export type Seat = z.infer<typeof seat>;
export const minutesNote = z.object({ id, kind: z.enum(MINUTES_NOTE_KINDS), raisedBy: z.string(), raisedOn: z.string(), /** null: the minutes hold a personnel case the reader may not open */ text: z.string().nullable(), createdAt: z.string() });
export const session = z.object({
  meetingId: id, /** false: planned, nobody has opened it yet */ opened: z.boolean(), cancelled: z.boolean(), kind: z.enum(MEETING_KINDS), today: z.string(), heldOn: z.string(), startsAt: z.string(), place: z.string(), remoteAllowed: z.boolean(),
  begunAt: z.string().nullable(), endedAt: z.string().nullable(), leaderMandateId: id.nullable(), writerMandateId: id.nullable(), general: z.string().nullable(),
  /** who may have written the minutes: everybody with a vote and the office staff */
  writers: z.array(z.object({ mandateId: id, name: z.string() })),
  seats: z.number(), base: z.number(), attendance: z.array(seat),
  /** false: some items are about personnel cases the reader may not open, so there is no paper for them */
  whole: z.boolean(),
  items: z.array(z.object({
    id, position: z.number(), title: z.string(), goal: z.string(), majority: z.enum(MAJORITIES), announced: z.boolean(), /** day of the supplement that brought it, if it was not in the first invitation */ addedOn: z.string().nullable(), /** the supplement came too late: needs the consent of all present */ late: z.boolean(), javVotes: z.boolean(), dropped: z.boolean(), admission: admissionInput.nullable(),
    /** announced, or everybody who is there now has agreed to deal with it */
    admitted: z.boolean(),
    /** texts are left out: a personnel case the reader may not open */
    restricted: z.boolean(), text: z.string().nullable(), proposal: z.string().nullable(), papers: z.array(attachment),
    case: z.object({ id, number: z.string(), kind: z.enum(CASE_KINDS), periods: z.array(casePeriod), /** what silence meant on the day of the meeting, as the paper prints it */ silent: z.array(casePeriod.shape.word.unwrap()) }).nullable(),
    absences: z.array(z.object({ participantId: id, reason: z.enum(ITEM_ABSENCE_REASONS) })), /** whom the case names; they do not vote unless the note says why */ affectedIds: z.array(id), /** those of them the case is about: they never vote */ ownCaseIds: z.array(id), affectedNote: z.string().nullable(), voterIds: z.array(id), voters: z.number(), quorum: z.boolean(), resolutions: z.array(resolution),
    /** suspended resolutions this item can vote on again; `needsAgreement`: within the week, only if the body that asked for it agrees */
    again: z.array(z.object({ id, number: z.string(), needsAgreement: z.boolean() })), version: z.string(),
  })),
  gaps: z.array(z.enum(MINUTES_GAPS)), notes: z.array(minutesNote), scan: z.array(attachment),
  print: z.object({ no: z.number(), at: z.string(), fingerprint: z.string(), /** the content is still the printed one */ current: z.boolean() }).nullable(),
  signature: z.object({ on: z.string(), chairId: id, secondId: id, originalPlace: z.string() }).nullable(), version: z.string(),
});
export type Session = z.infer<typeof session>;
export type SessionItem = Session['items'][number];
export const minutesPatch = patchOf(z.object({ begunAt: time.nullable(), endedAt: time.nullable(), leaderMandateId: id.nullable(), writerMandateId: id.nullable(), general: optLine(20_000) }));
/** `participantId`: the office enters what a member without access sent by mail. */
export const confirmationInput = z.object({ text: line(500, 10), participantId: id.optional() });
export const signatureInput = z.object({ signedOn: day, chairId: id, secondId: id, originalPlace: line(200, 2) }).refine((s) => s.chairId !== s.secondId, { path: ['secondId'], message: 'Es unterschreiben zwei verschiedene Personen.' });
export const minutesNoteInput = z.object({ kind: z.enum(MINUTES_NOTE_KINDS), raisedBy: line(160, 2), raisedOn: day, text: line(20_000, 3) });
export const excerptQuery = z.object({ itemIds: z.string().max(8000).transform((s) => s.split(',')).pipe(z.array(id).min(1).max(200)) });
