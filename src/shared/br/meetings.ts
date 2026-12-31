import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { attachment, cursor, day, GOALS, GUEST_KINDS, id, limit, line, MAJORITIES, MEETING_KINDS, optLine, PARTICIPANT_ROLES, queryBool, REPLY_REASONS, STAND_IN_RULES, time } from './common.ts';

export const MEETING_STATES = ['draft', 'planned', 'invited', 'open', 'signed', 'cancelled'] as const;
/** `draft`: made by an agent, not adopted yet. */
export const meetingRow = z.object({
  id, kind: z.enum(MEETING_KINDS), heldOn: z.string(), startsAt: z.string(), place: z.string(), remoteAllowed: z.boolean(), state: z.enum(MEETING_STATES), viaAgent: z.boolean(),
});
export type MeetingRow = z.infer<typeof meetingRow>;
export const meetingQuery = z.object({ from: day.optional(), to: day.optional(), cursor, limit });

const when = z.object({ heldOn: day, startsAt: time, place: line(200) });
const fields = when.extend({ kind: z.enum(MEETING_KINDS), remoteAllowed: z.boolean(), /** last day to object to video, § 30 (2) no. 3 */ remoteUntil: day.nullable() });
/** `copyOf`: takes the titles and goals of an earlier meeting's agenda along, no case and no wording. */
export const meetingInput = patchOf(fields).required({ heldOn: true, startsAt: true, place: true }).extend({ copyOf: id.optional() });
export const meetingPatch = patchOf(fields.extend({ employerToldOn: day.nullable(), remoteObjections: z.number().int().min(0).max(99) }));

export const participant = z.object({
  id, role: z.enum(PARTICIPANT_ROLES), mandateId: id.nullable(), name: z.string(), guestKind: z.enum(GUEST_KINDS).nullable(),
  standsFor: id.nullable(), onlyItemId: id.nullable(), rule: z.enum(STAND_IN_RULES).nullable(), ruleNote: z.string().nullable(),
  invitation: z.enum(['none', 'sent', 'by_hand', 'opened', 'failed']), reply: z.enum(['yes', 'no']).nullable(), replyReason: z.enum(REPLY_REASONS).nullable(), repliedAt: z.string().nullable(),
  /** the signed-in person's own row */
  own: z.boolean(),
});
export type Participant = z.infer<typeof participant>;
export const agendaItem = z.object({
  id, position: z.number(), title: z.string(), goal: z.enum(GOALS), majority: z.enum(MAJORITIES), javVotes: z.boolean(), announced: z.boolean(), dropped: z.boolean(),
  /** draft of an agent that nobody has adopted yet */
  draft: z.boolean(), hasCase: z.boolean(), version: z.string(),
});
export type AgendaItem = z.infer<typeof agendaItem>;
/** Agents get no participants; stand-ins for one item get that item only. */
export const meetingDetail = meetingRow.extend({
  remoteUntil: z.string().nullable(), remoteObjections: z.number(), employerToldOn: z.string().nullable(), invitedAt: z.string().nullable(), cancelReason: z.string().nullable(),
  items: z.array(agendaItem), participants: z.array(participant).optional(), version: z.string(),
});
export type MeetingDetail = z.infer<typeof meetingDetail>;

const itemFields = z.object({ title: line(200, 2), goal: z.enum(GOALS), majority: z.enum(MAJORITIES), proposal: optLine(20_000), javVotes: z.boolean() });
export const itemInput = patchOf(itemFields).required({ title: true, goal: true });
export const itemPatch = patchOf(itemFields);
/** `caseId` only for people who may open the case; `papers` for guests only those marked for them. */
export const itemDetail = agendaItem.extend({ meetingId: id, proposal: z.string().nullable(), papers: z.array(attachment), caseId: id.nullable() });
export type ItemDetail = z.infer<typeof itemDetail>;
export const orderInput = z.object({ itemIds: z.array(id).min(1).max(200).refine((l) => new Set(l).size === l.length, 'Ein Punkt steht doppelt in der Liste.') });
export const paperQuery = z.object({ forGuests: queryBool.default(false), employerSecret: queryBool.default(false) });

export const guestInput = z.union([z.object({ mandateId: id }).strict(), z.object({ name: line(160, 2), kind: z.enum(GUEST_KINDS) }).strict()]);
export const invitationInput = z.object({ /** participants who get paper instead of a mail */ byHand: z.array(id).max(200).default([]) });
export const invitationAnswer = z.object({ sent: z.number(), byHand: z.number(), failed: z.number(), supplement: z.boolean(), meeting: meetingDetail });
export const replyInput = z.discriminatedUnion('reply', [z.object({ reply: z.literal('yes') }), z.object({ reply: z.literal('no'), reason: z.enum(REPLY_REASONS) })]);
export const standInInput = z.object({ mandateId: id, itemId: id.optional(), note: optLine(500).optional() });
export const cancelInput = z.object({ reason: line(300, 3), copyTo: when.optional() });
export const cancelAnswer = z.object({ told: z.number(), failed: z.number(), copyId: id.nullable() });

/** Gaps of a meeting (design section 3.4). None of them stops the invitation. */
export const CHECKS = ['member_not_invited', 'stand_in_missing', 'sbv_not_invited', 'jav_not_invited', 'employer_not_told', 'notice_too_short', 'notice_unclear', 'item_late', 'proposal_missing', 'after_target', 'affected_member', 'video_without_clause', 'too_many_objections', 'term_over', 'mandate_over'] as const;
export const checkList = z.object({ complete: z.boolean(), gaps: z.array(z.object({ key: z.enum(CHECKS), itemId: id.optional(), participantId: id.optional(), text: z.string() })) });
export type CheckList = z.infer<typeof checkList>;
