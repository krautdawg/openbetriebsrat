import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'kysely';
import { audit } from '../audit.ts';
import { config } from '../config.ts';
import type { Db } from '../db.ts';
import { deleteChain, deletionBlocker, lockChain } from '../files/chain.ts';
import { anonymiseCouncil, councilBlockers, eraseCaseAgain } from '../br/gdpr.ts';
import type { Actor } from '../policy.ts';
import { purgeTenant, recordPurgeFile } from '../tenantPurge.ts';
import { orgToday } from '../tenant.ts';

export const ANONYMOUS = 'Anonymisiert';
const erasureFile = () => join(config.filesDir, 'erasure-log.jsonl');

/** Reasons that keep a person from being anonymised today; empty when it may go ahead. A product adds its own (open cases, retention periods). */
export async function anonymiseBlockers(tx: Db, organizationId: string, personId: string, actor?: Actor) {
  const out: string[] = [];
  const p = await tx.selectFrom('person').select(['legal_hold_reason', 'anonymised_at']).where('id', '=', personId).where('organization_id', '=', organizationId).executeTakeFirst();
  if (!p) return ['Person nicht gefunden.'];
  if (p.anonymised_at) return ['Schon anonymisiert.'];
  if (p.legal_hold_reason) out.push(`Löschsperre: ${p.legal_hold_reason}`);
  out.push(...(await councilBlockers(tx, organizationId, personId, actor)));
  return out;
}

/** True when more erasures are committed than an export snapshot contained (call under lockErasures). */
export async function erasuresSince(tx: Db, organizationId: string, inSnapshot: number) {
  const now = await tx.selectFrom('erasure_log').select(sql<number>`count(*)::int`.as('n')).where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  return now.n > inSnapshot;
}

/** Erasures and the end of a full export of one organisation never overlap (see runFullExport). */
export const lockErasures = (tx: Db, organizationId: string) => sql`select pg_advisory_xact_lock(hashtext(${`erasure:${organizationId}`}))`.execute(tx);

/** Removes a person's personal data; the row stays with an opaque id. Files under retention or legal hold stay. */
export async function anonymise(tx: Db, organizationId: string, personId: string) {
  await lockErasures(tx, organizationId);
  await tx.selectFrom('person').select('id').where('id', '=', personId).where('organization_id', '=', organizationId).forUpdate().executeTakeFirstOrThrow();
  const today = await orgToday(tx, organizationId);
  await tx
    .updateTable('person')
    .set({ kind: 'natural', first_name: null, last_name: ANONYMOUS, company_name: null, birth_date: null, email: null, phone: null, street: null, postal_code: null, city: null, note: null, custom: sql`'{}'::jsonb`, anonymised_at: new Date(), updated_at: new Date() })
    .where('id', '=', personId)
    .execute();
  // Tasks about the person ("Müller zurückrufen") go with their audit trail.
  await tx.deleteFrom('task').where('person_id', '=', personId).execute();
  // Deletable files of the person go; vouchers in retention and files on hold stay.
  const heads = await tx.selectFrom('file').select('id').where('person_id', '=', personId).where('superseded_at', 'is', null).execute();
  for (const h of heads) {
    const chain = await lockChain(tx, h.id);
    if (chain && !deletionBlocker(chain, today)) await deleteChain(tx, chain);
  }
  await tx.updateTable('delivery').set({ status: 'skipped', error: null }).where('person_id', '=', personId).where('status', 'in', ['queued', 'sending']).execute();
  await tx.updateTable('delivery').set({ email: '', error: null }).where('person_id', '=', personId).execute();
  await tx.deleteFrom('consent').where('person_id', '=', personId).execute();
  await anonymiseCouncil(tx, organizationId, personId);
  // Audit entries keep what happened and when, not the values (the trigger allows exactly this inside the scrub),
  // also those of tasks and files deleted long ago. A file that stays keeps its entries.
  await sql`select set_config('ov.scrub', 'on', true)`.execute(tx);
  await tx.updateTable('audit_event').set({ diff: null }).where('organization_id', '=', organizationId).where((eb) => eb.or([eb('person_id', '=', personId), eb('entity_id', '=', personId)])).where('diff', 'is not', null)
    .where((eb) => eb.or([eb('entity_type', '<>', 'file'), eb.not(eb.exists(eb.selectFrom('file').select('file.id').where(sql<boolean>`file.id::text = audit_event.entity_id`)))])).execute();
  await sql`select set_config('ov.scrub', 'off', true)`.execute(tx);
  await dropCopies(tx, organizationId);
  await tx.insertInto('erasure_log').values({ organization_id: organizationId, person_id: personId }).execute();
}

/** Copies that may still hold what was just erased. */
export async function dropCopies(tx: Db, organizationId: string) {
  // Full exports are recreated on demand, never kept past an erasure.
  await tx.deleteFrom('file').where('organization_id', '=', organizationId).where('purpose', '=', 'export').execute();
  // Stored API responses may name the person. The keys stay, so a retry is still recognised as done.
  await tx.updateTable('idempotency_key').set({ response: null }).where('organization_id', '=', organizationId).where('response', 'is not', null).execute();
}

/** Appends the erasure outside the database (after commit), so restoring an older backup can replay it. */
export async function recordErasureFile(organizationId: string, personId: string) {
  await appendErasure({ o: organizationId, p: personId });
}
/** The same for a case (br/retention.ts): the person of an erased case can still have other records. */
export const recordCaseErasureFile = (organizationId: string, caseId: string, filesOnly: boolean) => appendErasure({ o: organizationId, c: caseId, ...(filesOnly && { files: true }) });
async function appendErasure(what: Record<string, unknown>) {
  await mkdir(config.filesDir, { recursive: true });
  await appendFile(erasureFile(), JSON.stringify({ ...what, at: new Date().toISOString() }) + '\n', { mode: 0o600 });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Run at start-up before requests. The file is the copy that survives a database restore: first every erasure the
 * database knows but the file lacks is appended (a failed append after commit), then every erasure in the file whose
 * person or case is back is repeated. Unreadable lines are skipped and reported.
 */
export async function replayErasures(db: Db, log: { warn: (msg: string) => void } = console) {
  let text = '';
  try {
    text = await readFile(erasureFile(), 'utf8');
  } catch {
    // no file yet
  }
  const seen = new Set<string>();
  const entries: { o: string; p: string }[] = [], cases: { o: string; c: string; files: boolean }[] = [];
  const caseKey = (c: string, files: boolean) => (files ? `${c}:files` : c);
  const purged = new Set<string>();
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const { o, p, c, files, purge } = JSON.parse(line) as { o: unknown; p?: unknown; c?: unknown; files?: unknown; purge?: unknown };
      // A purge intent, or its withdrawal after a rollback (the later line wins).
      if (typeof purge === 'boolean' && typeof o === 'string' && UUID.test(o)) {
        if (purge) purged.add(o);
        else purged.delete(o);
        return;
      }
      if (typeof o === 'string' && UUID.test(o) && typeof c === 'string' && UUID.test(c)) {
        seen.add(caseKey(c, !!files));
        cases.push({ o, c, files: !!files });
        return;
      }
      if (typeof o !== 'string' || typeof p !== 'string' || !UUID.test(o) || !UUID.test(p)) throw new Error('shape');
      seen.add(p);
      entries.push({ o, p });
    } catch {
      log.warn(`erasure log line ${i + 1} unreadable, skipped`);
    }
  });
  for (const r of await db.selectFrom('erasure_log').select(['organization_id', 'person_id', 'case_id', 'files_only']).execute()) {
    const key = r.person_id ?? caseKey(r.case_id!, r.files_only);
    if (seen.has(key)) continue;
    if (r.person_id) await recordErasureFile(r.organization_id, r.person_id);
    else await recordCaseErasureFile(r.organization_id, r.case_id!, r.files_only);
    seen.add(key);
  }
  // Deleted organisations (managed hosting): the database record wins if the file append failed after the commit.
  for (const r of await db.selectFrom('operator_event').select('organization_id').where('action', '=', 'tenant.purged').execute()) {
    if (purged.has(r.organization_id)) continue;
    await recordPurgeFile(r.organization_id);
    purged.add(r.organization_id);
  }
  let n = 0;
  // Every failure is collected; the start stops afterwards, so restored personal data is never served.
  const failed: string[] = [];
  for (const o of purged) {
    if (!(await db.selectFrom('organization').select('id').where('id', '=', o).executeTakeFirst())) continue;
    try {
      await purgeTenant(db, o);
      log.warn(`organisation ${o} deleted again after a restore`);
      n++;
    } catch (err) {
      log.warn(`Deletion of organisation ${o} could not be repeated after the restore; repeat it by hand: ${String(err)}`);
      failed.push(`organisation ${o}`);
    }
  }
  for (const { o, p } of entries) {
    if (purged.has(o)) continue;
    // One erasure that cannot be repeated must not keep the server from starting; it is logged for the operator.
    const again = await db.transaction().execute(async (tx) => {
      const row = await tx.selectFrom('person').select('anonymised_at').where('id', '=', p).where('organization_id', '=', o).forUpdate().executeTakeFirst();
      if (!row || row.anonymised_at) return false;
      await anonymise(tx, o, p);
      await audit(tx, o, null, { action: 'person.anonymised_again', entityType: 'person', entityId: p });
      return true;
    }).catch((err: unknown) => {
      log.warn(`Erasure of person ${p} (organization ${o}) could not be repeated after the restore; repeat it by hand: ${String(err)}`);
      failed.push(`person ${p}`);
      return false;
    });
    if (again) n++;
  }
  // After the people: anonymising somebody has already emptied their closed cases.
  for (const { o, c, files } of cases) {
    if (purged.has(o)) continue;
    const again = await db.transaction().execute(async (tx) => {
      await lockErasures(tx, o);
      if (!(await eraseCaseAgain(tx, o, c, files))) return false;
      await dropCopies(tx, o);
      await audit(tx, o, null, { action: 'case.erased_again', entityType: 'council_case', entityId: c });
      return true;
    }).catch((err: unknown) => {
      log.warn(`Erasure of case ${c} (organization ${o}) could not be repeated after the restore; repeat it by hand: ${String(err)}`);
      failed.push(`case ${c}`);
      return false;
    });
    if (again) n++;
  }
  if (failed.length) throw new Error(`Nach dem Zurückspielen ließen sich ${failed.length} Löschungen nicht wiederholen (${failed.join(', ')}). Der Server startet erst, wenn sie nachgeholt sind (siehe docs/operations.md).`);
  return n;
}
