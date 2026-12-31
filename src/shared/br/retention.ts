import { z } from 'zod';
import { CASE_KINDS, id } from './common.ts';

export const RETENTION_REASONS = ['six_months_after_closing', 'seven_months_after_dismissal', 'dismissal_day_missing', 'hiring_files', 'kept_before'] as const;
/** A closed case that is due; nothing is erased without a click. */
export const retentionProposal = z.object({ caseId: id, number: z.string(), kind: z.enum(CASE_KINDS), closedOn: z.string(), dueOn: z.string(), reason: z.enum(RETENTION_REASONS), version: z.string() });
export type RetentionProposal = z.infer<typeof retentionProposal>;
export const retentionPage = z.object({ proposals: z.array(retentionProposal), held: z.array(z.object({ caseId: id, number: z.string(), holdReason: z.string() })) });
export type RetentionPage = z.infer<typeof retentionPage>;
/** `only: files` = the papers of a hiring, whose case itself is not due yet. Without it the whole case goes. */
export const eraseInput = z.object({ only: z.literal('files').optional() }).nullish();
export const erased = z.object({ number: z.string(), kind: z.enum(CASE_KINDS), personAnonymised: z.boolean(), files: z.number() });
export type Erased = z.infer<typeof erased>;
export const registerText = z.object({ text: z.string() });
