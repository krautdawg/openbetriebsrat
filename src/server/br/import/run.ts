import { type Selectable, sql } from 'kysely';
import { type ImportLayout, numberText } from '../../../shared/br/common.ts';
import type { importPatch, ImportPreview, ImportRun } from '../../../shared/br/imports.ts';
import type { z } from 'zod';
import type { UiLang } from '../../../shared/lang.ts';
import { audit } from '../../audit.ts';
import { decrypt, encrypt } from '../../crypto.ts';
import type { Db } from '../../db.ts';
import { versionOf } from '../../http/concurrency.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { assertCanAdd } from '../../limits.ts';
import { msg } from '../../lang/index.ts';
import type { Actor } from '../../policy.ts';
import { lockCouncil } from '../council.ts';
import { findOrCreatePerson } from '../people.ts';
import type { ImportRunTable } from '../tables.ts';
import { type Mapping, readTable } from './index.ts';
import { fieldsOf, numberOf } from './layouts.ts';
import { coversOf, type Draft, type NewCase, type NewMandate, type NewResolution, prepare, type Term } from './preview.ts';

export type Run = Selectable<ImportRunTable>;
export const runDto = (r: Run): ImportRun => ({ id: r.id, layout: r.layout, fileName: r.file_name, status: r.status, createdAt: r.created_at.toISOString(), committedAt: r.committed_at?.toISOString() ?? null, counts: r.counts as Record<string, number>, version: versionOf(r.updated_at) });

/** Previews hold names from the file, so they go after a day. The page asks on every call, the hourly job for councils nobody opens. */
export const dropOldPreviews = (db: Db, organizationId?: string) => db.deleteFrom('import_run').where('status', '=', 'preview').where('created_at', '<', sql<Date>`now() - interval '24 hours'`)
  .$if(!!organizationId, (q) => q.where('organization_id', '=', organizationId!)).execute();

export async function findRun(db: Db, organizationId: string, id: string, lock = false): Promise<Run> {
  await dropOldPreviews(db, organizationId);
  const r = await db.selectFrom('import_run').selectAll().where('id', '=', id).where('organization_id', '=', organizationId).$if(lock, (q) => q.forUpdate()).executeTakeFirst();
  if (!r) throw notFound('Übernahme');
  return r;
}
const done = () => new Problem(409, 'import-done', 'Diese Liste ist schon übernommen.', 'Lade die Datei neu hoch, wenn Du sie noch einmal einlesen willst.');
function draftOf(r: Run): Draft {
  if (r.status !== 'preview') throw done();
  try {
    const d = JSON.parse(decrypt(r.rows_encrypted!)) as Draft;
    if (Array.isArray(d.columns) && Array.isArray(d.rows)) return d;
  } catch { /* the key was changed, or an older version wrote it */ }
  throw new Problem(409, 'import-unreadable', 'Diese Vorschau lässt sich nicht mehr öffnen.', 'Lade die Datei noch einmal hoch.');
}
const columnsOf = (d: Draft) => JSON.stringify(Object.fromEntries(d.columns.map((c) => [c.name, c.field])));

export async function previewOf(db: Db, r: Run, lang: UiLang): Promise<ImportPreview> {
  if (r.status !== 'preview') return { ...runDto(r), columns: [], fields: [], questions: [], rows: [], open: [] };
  const { take: _, term: __, ...p } = await prepare(db, r.organization_id, r.layout, draftOf(r), lang);
  return { ...runDto(r), ...p };
}

export async function createRun(db: Db, actor: Actor, v: { layout: ImportLayout; bytes: Buffer; fileName: string; mapping?: Mapping }, lang: UiLang): Promise<ImportPreview> {
  await dropOldPreviews(db, actor.organizationId);
  const d: Draft = { ...readTable(v.bytes, v.layout, v.mapping), decisions: {} };
  return db.transaction().execute(async (tx) => {
    const p = await prepare(tx, actor.organizationId, v.layout, d, lang);
    // The same person sending the same file again replaces their preview.
    await tx.deleteFrom('import_run').where('organization_id', '=', actor.organizationId).where('status', '=', 'preview').where('layout', '=', v.layout).where('file_name', '=', v.fileName).where('created_by', '=', actor.userId).execute();
    const r = await tx.insertInto('import_run').values({ organization_id: actor.organizationId, layout: v.layout, file_name: v.fileName, rows_encrypted: encrypt(JSON.stringify(d)), mapping: columnsOf(d), counts: JSON.stringify(p.counts), created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
    await audit(tx, actor.organizationId, actor, { action: 'import.previewed', entityType: 'import_run', entityId: r.id, diff: { layout: [null, v.layout], rows: [null, p.counts.rows] } });
    return previewOf(tx, r, lang);
  });
}

export async function patchRun(tx: Db, r: Run, b: z.infer<typeof importPatch>, lang: UiLang): Promise<ImportPreview> {
  const d = draftOf(r);
  if (b.mapping) {
    const fields = fieldsOf(r.layout), wanted = b.mapping;
    for (const [name, field] of Object.entries(wanted)) {
      if (field !== null && !fields.some((f) => f === field)) throw new Problem(422, 'unknown-field', 'Dieses Feld gibt es bei dieser Liste nicht.');
      if (field !== null && !d.columns.some((c) => c.name === name)) throw new Problem(409, 'column-not-stored', 'Diese Spalte ist nicht gespeichert.', 'Lade die Datei noch einmal hoch und ordne die Spalte dabei zu.');
    }
    const next = d.columns.map((c) => (Object.hasOwn(wanted, c.name) ? wanted[c.name]! : c.field));
    const kept = next.filter((f) => f !== null);
    if (new Set(kept).size < kept.length) throw new Problem(422, 'field-twice', 'Zwei Spalten haben dasselbe Feld.', 'Wähle für eine der beiden ein anderes Feld oder „nicht übernehmen“.');
    // A column that is not wanted goes for good, with its cells.
    d.dropped.push(...d.columns.filter((_, i) => next[i] === null).map((c) => c.name));
    d.rows = d.rows.map((row) => ({ line: row.line, cells: row.cells.filter((_, i) => next[i] !== null) }));
    d.columns = d.columns.flatMap((c, i) => (next[i] ? [{ name: c.name, field: next[i] as typeof c.field }] : []));
  }
  Object.assign(d.decisions, b.decisions);
  const { counts } = await prepare(tx, r.organization_id, r.layout, d, lang);
  const after = await tx.updateTable('import_run').set({ rows_encrypted: encrypt(JSON.stringify(d)), mapping: columnsOf(d), counts: JSON.stringify(counts) }).where('id', '=', r.id).returningAll().executeTakeFirstOrThrow();
  return previewOf(tx, after, lang);
}

/** Highest number taken over per year: the council's own numbers go on behind it (2027/015 → 2027/016). */
async function raiseNumbers(tx: Db, organizationId: string, kind: 'case' | 'resolution', numbers: { year: number; no: number }[]) {
  const top = new Map<number, number>();
  for (const n of numbers) top.set(n.year, Math.max(n.no, top.get(n.year) ?? 0));
  for (const [year, no] of top) {
    await sql`insert into number_sequence (organization_id, kind, year, next_value) values (${organizationId}, ${kind}, ${year}, ${no + 1})
      on conflict (organization_id, kind, year) do update set next_value = greatest(number_sequence.next_value, excluded.next_value)`.execute(tx);
  }
}

export async function commitRun(tx: Db, actor: Actor, id: string, lang: UiLang): Promise<Run> {
  const org = actor.organizationId;
  await lockCouncil(tx, org);
  const r = await findRun(tx, org, id, true);
  const { take, open, term, counts } = await prepare(tx, org, r.layout, draftOf(r), lang);
  if (open.length) throw new Problem(409, 'import-open', 'Die Liste ist noch nicht fertig.', open.join(' '));
  const run = { organization_id: org, import_id: r.id }, people: string[] = [];
  const person = async (name: { lastName: string; firstName: string | null }) => {
    const p = await findOrCreatePerson(tx, org, name);
    if (p.created) people.push(p.id);
    return p;
  };
  const rows = <L extends ImportLayout>(layout: L) => take.flatMap((x) => (x[layout] ? [{ line: x.line, v: x[layout] }] : []));

  if (r.layout === 'cases') await writeCases(rows('cases'));
  else if (r.layout === 'council') await writeCouncil(rows('council').map((x) => x.v), term!);
  else await writeResolutions(rows('resolutions').map((x) => x.v));

  async function writeCases(list: { line: number; v: NewCase }[]) {
    // A number of the list stays the number of the case when it has the form of this app and is free.
    const own = list.filter((x) => x.v.number?.year === x.v.year).map((x) => x.v.number!);
    const used = new Set((await tx.selectFrom('council_case').select(['case_year', 'case_no']).where('organization_id', '=', org).execute()).map((c) => numberText(c.case_year, c.case_no)));
    await raiseNumbers(tx, org, 'case', own);
    for (const { line, v } of list) {
      await assertCanAdd(tx, org, 'case');
      let no = v.number?.year === v.year && !used.has(numberText(v.year, v.number.no)) ? v.number.no : null;
      no ??= (await sql<{ n: number }>`select br_next_number(${org}, 'case', ${v.year}) as n`.execute(tx)).rows[0]!.n;
      used.add(numberText(v.year, no));
      const f = v.facts;
      const { id: caseId } = await tx.insertInto('council_case').values({
        ...run, case_year: v.year, case_no: no, kind: f.kind, person_id: v.person ? (await person(v.person)).id : null, department: v.department, effective_on: v.effectiveOn,
        received_on: f.receivedOn, received_at: f.receivedAt, received_by: f.receivedBy, documents: f.documents, note_encrypted: encrypt(v.note), created_by: actor.userId,
      }).returning('id').executeTakeFirstOrThrow();
      if (v.reply) {
        await tx.insertInto('case_reply').values({
          ...run, case_id: caseId, kind: v.reply.kind, covers: coversOf(f.kind, v.reply.kind), written_on: v.reply.writtenOn, created_by: actor.userId,
          ...(v.reply.deliveredOn && { delivered_on: v.reply.deliveredOn, delivered_to: msg('de', 'br.import.stored.deliveredTo'), proof: 'other' as const, proof_note: msg('de', 'br.import.stored.proof', { line }) }),
        }).execute();
      }
    }
  }

  async function writeResolutions(list: NewResolution[]) {
    await tx.insertInto('old_resolution').values(list.map((v) => ({ ...run, number: v.number, held_on: v.heldOn, topic: v.topic, wording_encrypted: encrypt(v.wording), votes_text: v.votes, result_text: v.result }))).execute();
    await raiseNumbers(tx, org, 'resolution', list.map((v) => (v.number ? numberOf(v.number) : null)).filter((n) => n !== null));
  }

  async function writeCouncil(list: NewMandate[], t: Term) {
    await tx.updateTable('council_term').set({ election: t.election, minority_gender: t.minorityGender, minority_min: t.minorityMin }).where('id', '=', t.id).execute();
    for (const v of list) {
      if (v.mandateId) {
        await tx.updateTable('mandate').set({ ...(v.listLabel && { list_label: v.listLabel }), ...(v.listPlace && { list_place: v.listPlace }), ...(v.votes !== null && { votes: v.votes }), ...(v.gender && { gender: v.gender }) }).where('id', '=', v.mandateId).execute();
        continue;
      }
      const p = await person(v.person);
      if (p.created && v.email) await tx.updateTable('person').set({ email: v.email }).where('id', '=', p.id).execute();
      const m = await tx.insertInto('mandate').values({ ...run, term_id: t.id, person_id: p.id, kind: v.kind, list_label: v.listLabel, list_place: v.listPlace, votes: v.votes, gender: v.gender, starts_on: t.startsOn }).returning('id').executeTakeFirstOrThrow();
      if (v.office) await tx.insertInto('council_office').values({ organization_id: org, mandate_id: m.id, office: v.office, starts_on: sql<string>`br_today(${org})` }).execute();
    }
  }

  const written = { ...counts, new: take.filter((x) => !x.council?.mandateId).length, people: people.length, replies: take.filter((x) => x.cases?.reply).length };
  const after = await tx.updateTable('import_run').set({ status: 'committed', committed_at: sql<Date>`now()`, rows_encrypted: null, person_ids: people, counts: JSON.stringify(written) }).where('id', '=', r.id).returningAll().executeTakeFirstOrThrow();
  await audit(tx, org, actor, { action: 'import.committed', entityType: 'import_run', entityId: r.id, diff: { layout: [null, r.layout], new: [null, written.new] } });
  return after;
}

/** Rows of a run that somebody changed or built on since; the triggers move `updated_at` by a millisecond within the commit itself. */
const touched = (alias: string, committedAt: Date) => sql<boolean>`${sql.ref(`${alias}.updated_at`)} > ${committedAt}::timestamptz + interval '1 second'`;
const inUse = (detail: string) => new Problem(409, 'import-in-use', 'Darauf baut schon etwas auf.', detail);

export async function undoRun(tx: Db, actor: Actor, id: string): Promise<Run> {
  const org = actor.organizationId;
  await lockCouncil(tx, org);
  const r = await findRun(tx, org, id, true);
  if (r.status !== 'committed') throw new Problem(409, 'import-not-committed', r.status === 'undone' ? 'Diese Übernahme ist schon rückgängig gemacht.' : 'Diese Liste ist noch nicht übernommen.');
  const at = r.committed_at!;

  // The cases first, locked: an agenda item or a file added meanwhile waits for this transaction and then finds no case.
  await tx.selectFrom('council_case').select('id').where('import_id', '=', r.id).forUpdate().execute();
  const busy = await tx.selectFrom('council_case as c').select(['c.case_year', 'c.case_no']).where('c.organization_id', '=', org).where('c.import_id', '=', r.id).where((eb) => eb.or([
    touched('c', at), eb('c.closed_on', 'is not', null),
    eb.exists(eb.selectFrom('agenda_item as i').select('i.id').whereRef('i.case_id', '=', 'c.id')),
    eb.exists(eb.selectFrom('attachment as a').select('a.file_id').whereRef('a.case_id', '=', 'c.id')),
    eb.exists(eb.selectFrom('case_reply as y').select('y.id').whereRef('y.case_id', '=', 'c.id').where((e) => e.or([
      e('y.import_id', 'is distinct from', r.id), touched('y', at), e.exists(e.selectFrom('attachment as a').select('a.file_id').whereRef('a.reply_id', '=', 'y.id'))]))),
  ])).orderBy('c.case_year').orderBy('c.case_no').execute();
  if (busy.length) throw inUse(`Betroffen: Anfrage ${busy.slice(0, 5).map((c) => numberText(c.case_year, c.case_no)).join(', ')}.`);

  const mandates = await tx.selectFrom('mandate as m').select(['m.id', 'm.person_id']).where('m.import_id', '=', r.id).forUpdate().execute();
  if (mandates.length) {
    const ids = mandates.map((m) => m.id);
    const used = await tx.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').select(['p.first_name', 'p.last_name']).where('m.id', 'in', ids).where((eb) => eb.or([
      touched('m', at),
      eb.exists(eb.selectFrom('participant as x').select('x.id').whereRef('x.mandate_id', '=', 'm.id')),
      eb.exists(eb.selectFrom('absence as x').select('x.id').whereRef('x.mandate_id', '=', 'm.id')),
      eb.exists(eb.selectFrom('person_account as x').select('x.person_id').whereRef('x.person_id', '=', 'm.person_id')),
      eb.exists(eb.selectFrom('council_office as x').select('x.id').whereRef('x.mandate_id', '=', 'm.id').where((e) => e.or([sql<boolean>`x.created_at > ${at}::timestamptz + interval '1 second'`, e('x.ends_on', 'is not', null)]))),
    ])).orderBy('p.last_name').execute();
    if (used.length) throw inUse(`Betroffen: ${used.slice(0, 5).map((p) => [p.first_name, p.last_name].filter(Boolean).join(' ')).join(', ')}.`);
    await tx.deleteFrom('council_office').where('mandate_id', 'in', ids).execute();
    await tx.deleteFrom('mandate').where('id', 'in', ids).execute();
  }
  await tx.deleteFrom('case_reply').where('import_id', '=', r.id).execute();
  await tx.deleteFrom('council_case').where('import_id', '=', r.id).execute();
  await tx.deleteFrom('old_resolution').where('import_id', '=', r.id).execute();
  // People this run made go with it, unless somebody used or changed their record since.
  for (const personId of r.person_ids) {
    await sql`savepoint person`.execute(tx);
    try {
      await tx.deleteFrom('person as p').where('p.id', '=', personId).where(sql<boolean>`not ${touched('p', at)}`).execute();
      await sql`release savepoint person`.execute(tx);
    } catch (e) {
      if ((e as { code?: string }).code !== '23503') throw e;
      await sql`rollback to savepoint person`.execute(tx);
    }
  }
  const after = await tx.updateTable('import_run').set({ status: 'undone', person_ids: [] }).where('id', '=', r.id).returningAll().executeTakeFirstOrThrow();
  await audit(tx, org, actor, { action: 'import.undone', entityType: 'import_run', entityId: r.id, diff: { layout: [r.layout, null] } });
  return after;
}
