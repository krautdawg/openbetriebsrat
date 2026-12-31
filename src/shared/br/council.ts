import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { ABSENCE_REASONS, day, ELECTIONS, GENDERS, id, line, MANDATE_KINDS, OFFICES, optLine, personRef } from './common.ts';
import { seats, termBase } from './settings.ts';
import { BY_HAND, PASSED_OVER } from './standIn.ts';

export const termInput = termBase;
export const termPatch = patchOf(termBase.omit({ startsOn: true })).extend({ seats: seats.optional(), reducedTo: z.number().int().min(1).max(98).nullable().optional(), reducedReason: line(300, 3).nullable().optional() });
export const term = z.object({
  id, seats: z.number(), reducedTo: z.number().nullable(), reducedReason: z.string().nullable(), election: z.enum(ELECTIONS), minorityGender: z.enum(['f', 'm']).nullable(), minorityMin: z.number().nullable(),
  startsOn: z.string(), regularEndOn: z.string(), endedOn: z.string().nullable(), active: z.boolean(), version: z.string(),
});
export type Term = z.infer<typeof term>;
/** The first day, and who the new council has elected: its chair and deputy begin with it. Until then the old offices go on. */
export const activateInput = z.object({ from: day, chairMandateId: id.optional(), deputyMandateId: id.optional() });

export const ACCOUNT_STATES = ['none', 'invited', 'active', 'locked'] as const;
export const mandate = z.object({
  id, termId: id, person: z.object({ id, name: z.string() }), kind: z.enum(MANDATE_KINDS), office: z.enum(OFFICES).nullable(),
  listLabel: z.string().nullable(), listPlace: z.number().nullable(), votes: z.number().nullable(), gender: z.enum(GENDERS).nullable(),
  startsOn: z.string(), endsOn: z.string().nullable(), endReason: z.string().nullable(), allowedOn: z.string().nullable(), casesAllowedOn: z.string().nullable(),
  account: z.enum(ACCOUNT_STATES), version: z.string(),
});
export type Mandate = z.infer<typeof mandate>;
const seat = z.object({ listLabel: optLine(80), listPlace: z.number().int().min(1).max(500).nullable(), votes: z.number().int().min(0).nullable(), gender: z.enum(GENDERS).nullable(), allowedOn: day.nullable(), casesAllowedOn: day.nullable() });
export const mandateInput = patchOf(seat).extend({ termId: id, person: personRef, kind: z.enum(MANDATE_KINDS), startsOn: day });
export const mandatePatch = patchOf(seat);
export const mandateEnd = z.object({ lastDay: day, reason: line(300, 3) });
export const mandateMoveUp = z.object({ from: day, reason: line(300, 3) });
export const officeInput = z.object({ mandateId: id, office: z.enum(OFFICES), startsOn: day });
export const office = z.object({ id, mandateId: id, office: z.enum(OFFICES), startsOn: z.string(), endsOn: z.string().nullable() });

export const standInProposal = z.object({
  candidate: z.object({ mandateId: id, name: z.string(), rule: z.enum(['next_on_list', 'by_votes']) }).nullable(),
  byHand: z.enum(BY_HAND).nullable(),
  passedOver: z.array(z.object({ mandateId: id, name: z.string(), why: z.enum(PASSED_OVER) })),
});

/** What the page says besides the list. `committee`: from nine seats § 27 wants a Betriebsausschuss, which this app does not know. */
export const COUNCIL_HINTS = ['free_seats', 'minority_below_minimum', 'committee', 'no_deputy_account', 'term_over'] as const;
export const councilPage = z.object({
  term: term.nullable(), next: term.nullable(), mandates: z.array(mandate), nextMandates: z.array(mandate),
  /** running and coming offices */
  offices: z.array(office),
  freeSeats: z.number(),
  /** members of the gender in the minority today, as far as entered; null = no minimum entered */
  minorityCount: z.number().nullable(), hints: z.array(z.enum(COUNCIL_HINTS)),
});
export type CouncilPage = z.infer<typeof councilPage>;

export const accountInput = z.object({ email: z.email('Bitte gib eine gültige E-Mail-Adresse an.').max(254).transform((v) => v.toLowerCase()), lang: z.enum(['de', 'en']).default('de') });
/** The link is shown once; `mailed` false = pass it on by hand. */
export const accountInvitation = z.object({ inviteLink: z.string(), expiresAt: z.string(), mailed: z.boolean() });

export const absence = z.object({ id, mandateId: id, name: z.string(), startsOn: z.string(), endsOn: z.string(), reason: z.enum(ABSENCE_REASONS), own: z.boolean() });
export type Absence = z.infer<typeof absence>;
/** Never an illness: there is no field for it. Without `mandateId` the own mandate. */
export const absenceInput = z.object({ mandateId: id.optional(), startsOn: day, endsOn: day, reason: z.enum(ABSENCE_REASONS) });
