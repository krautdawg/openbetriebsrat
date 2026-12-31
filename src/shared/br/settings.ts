import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { day, ELECTIONS, HOSTING_SHAPES, LANDS, line, LOCAL_HOLIDAYS, MANDATE_KINDS, OFFICES, time } from './common.ts';
import { LOCAL_OF } from './holidays.ts';

const base = z.object({
  employerName: line(200),
  /** the Betrieb the council was elected in */
  establishment: line(200),
  land: z.enum(LANDS),
  localHolidays: z.array(z.enum(LOCAL_HOLIDAYS)).max(LOCAL_HOLIDAYS.length).transform((l) => [...new Set(l)]).default([]),
  /** more than twenty voters in the company: § 99 BetrVG applies */
  overTwenty: z.boolean(),
  hostingShape: z.enum(HOSTING_SHAPES),
});
/** Seats of a council this app can carry: an odd number from three (§ 9 BetrVG). */
export const seats = z.number().int().min(3, 'Mindestens drei Sitze.').max(99).refine((n) => n % 2 === 1, 'Ein Betriebsrat hat eine ungerade Zahl von Sitzen.');
export const termBase = z.object({ seats, election: z.enum(ELECTIONS), minorityGender: z.enum(['f', 'm']).nullable(), minorityMin: z.number().int().min(0).max(99).nullable(), startsOn: day, regularEndOn: day });

export const councilSetup = base.extend({ office: z.enum(OFFICES), term: termBase });
export type CouncilSetup = z.infer<typeof councilSetup>;
export const councilSettingsPatch = patchOf(base.extend({
  /** the council's own value: a later receipt gets a note, never another date */
  officeClosesAt: time,
  /** days of notice in the rules of procedure, null = none agreed */
  inviteDays: z.number().int().min(0).max(30).nullable(),
  rulesAdoptedOn: day.nullable(),
  /** day of the resolution on the clause for video meetings, § 30 (2) no. 1 */
  videoClauseOn: day.nullable(),
}));
export type CouncilSettingsPatch = z.infer<typeof councilSettingsPatch>;
/** Whether a ticked local holiday exists in the state. */
export const localFits = (land: (typeof LANDS)[number], local: readonly (typeof LOCAL_HOLIDAYS)[number][]) => local.every((h) => LOCAL_OF[land]?.includes(h));

export const councilSettings = z.object({
  employerName: z.string(), establishment: z.string(), land: z.enum(LANDS), localHolidays: z.array(z.enum(LOCAL_HOLIDAYS)), overTwenty: z.boolean(), hostingShape: z.enum(HOSTING_SHAPES),
  officeClosesAt: z.string(), inviteDays: z.number().nullable(), rulesAdoptedOn: z.string().nullable(), videoClauseOn: z.string().nullable(),
  /** a second factor is required for personnel cases */
  factorForCases: z.boolean(),
  agents: z.object({ enabledAt: z.string(), resolutionOn: z.string() }).nullable(),
  version: z.string(),
});
export type CouncilSettings = z.infer<typeof councilSettings>;
export const councilSettingsAnswer = z.object({
  /** null until POST /council/setup */
  settings: councilSettings.nullable(),
  setUp: z.boolean(),
  /** who can technically read the data, one honest sentence per way of running the server */
  hostingNotes: z.record(z.enum(HOSTING_SHAPES), z.string()),
  /** who runs the server is fixed by the installation (HOSTING_SHAPE): no question, no other answer */
  hostingFixed: z.enum(HOSTING_SHAPES).nullable(),
  /** after a change of state or holidays: open cases whose last day is another one now */
  movedCases: z.number().int().optional(),
});
export type CouncilSettingsAnswer = z.infer<typeof councilSettingsAnswer>;

export const factorInput = z.object({ required: z.boolean() });
export const agentsInput = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false) }),
  z.object({ enabled: z.literal(true), resolutionOn: day, understood: z.literal(true, 'Bitte bestätige den Hinweis zum Anbieter des Agenten.') }),
]);

export const councilMe = z.object({
  setUp: z.boolean(),
  /** null = no running mandate */
  mandate: z.object({ id: z.uuid(), kind: z.enum(MANDATE_KINDS), startsOn: z.string(), endsOn: z.string().nullable() }).nullable(),
  office: z.enum(OFFICES).nullable(),
  /** meetings from today on this person is invited to */
  meetings: z.array(z.object({ id: z.uuid(), heldOn: z.string(), startsAt: z.string(), place: z.string() })),
});
export type CouncilMe = z.infer<typeof councilMe>;
