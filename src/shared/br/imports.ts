import { z } from 'zod';
import { casePeriod } from './cases.ts';
import { id, IMPORT_LAYOUTS, IMPORT_STATUSES } from './common.ts';
import { GROUPS } from './deadline.ts';

/** Column of the file → field of the layout; null = the column is not taken over. */
const mapping = z.record(z.string().max(200), z.string().max(60).nullable());
/** `mapping` only for columns the preview holds. `decisions`: answers to the questions, by their key; `row:<line>` = skip leaves a row out. */
export const importPatch = z.object({ mapping: mapping.optional(), decisions: z.record(z.string().max(200), z.string().max(200)).optional() });
/** `mapping` as JSON: columns the app does not recognise are dropped at the upload, so naming one by hand means sending the file again. */
export const importQuery = z.object({
  layout: z.enum(IMPORT_LAYOUTS),
  mapping: z.string().max(8000).optional().transform((v, ctx) => {
    if (!v) return undefined;
    try {
      return mapping.parse(JSON.parse(v));
    } catch {
      ctx.addIssue('Die Zuordnung der Spalten ist nicht lesbar.');
      return z.NEVER;
    }
  }),
});
export const importRun = z.object({
  id, layout: z.enum(IMPORT_LAYOUTS), fileName: z.string(), status: z.enum(IMPORT_STATUSES), createdAt: z.string(), committedAt: z.string().nullable(), counts: z.record(z.string(), z.number()), version: z.string(),
});
export type ImportRun = z.infer<typeof importRun>;

/** new = will be taken over, known = is in the app already, skipped = stays out. */
export const ROW_STATES = ['new', 'known', 'skipped'] as const;
export type RowState = (typeof ROW_STATES)[number];
/** Empty lists once the run is committed or undone: file and preview are gone then. */
export const importPreview = importRun.extend({
  /** field null = not taken over and not stored */
  columns: z.array(z.object({ name: z.string(), field: z.string().nullable(), samples: z.array(z.string()) })),
  fields: z.array(z.object({ key: z.string(), label: z.string(), required: z.boolean() })),
  questions: z.array(z.object({ key: z.string(), text: z.string(), options: z.array(z.object({ value: z.string(), label: z.string() })), answer: z.string().nullable() })),
  rows: z.array(z.object({
    line: z.number(), state: z.enum(ROW_STATES), values: z.record(z.string(), z.string().nullable()),
    /** calculated from the facts of the row; a different day in the file stands in `notes` */
    periods: z.array(casePeriod), group: z.enum(GROUPS).nullable(),
    problems: z.array(z.string()), notes: z.array(z.string()),
  })),
  /** What has to be settled before the list can be taken over. */
  open: z.array(z.string()),
});
export type ImportPreview = z.infer<typeof importPreview>;
