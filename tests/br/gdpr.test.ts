import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { councilBlockers, councilExport } from '../../src/server/br/gdpr.ts';
import type { Actor } from '../../src/server/policy.ts';
import { config } from '../../src/server/config.ts';
import { encrypt } from '../../src/server/crypto.ts';
import { recordCaseErasureFile, replayErasures } from '../../src/server/gdpr/service.ts';
import { ART15_TABLES } from '../../src/server/routes/privacy.ts';
import { reset, testApp } from '../helpers.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-gdpr-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());

let o: ExampleCouncil;
beforeEach(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
});
const closeCases = (values: object = {}) => db.updateTable('council_case').set({ closed_on: o.today, closed_as: 'withdrawn', closed_reason: `${EMPLOYEE.last} zog zurück`, calculation: '[]', ...values }).execute();

describe('anonymising', () => {
  it('waits for open and held cases and for a running mandate, and says which', async () => {
    const chair = o.as('chair');
    const open = await chair.post(`/persons/${o.employeeId}/anonymise`, {});
    expect(open.status).toBe(409);
    expect(open.body.blockers).toEqual([`Anfrage ${o.year}/001 ist noch offen.`, `Anfrage ${o.year}/002 ist noch offen.`]);
    // Somebody without the right to cases does not learn that there is one.
    expect(await councilBlockers(db, o.organizationId, o.employeeId, { grants: [] } as unknown as Actor)).toEqual(['Im Betriebsrat ist dazu noch etwas offen. Frag den Vorsitz.']);
    await closeCases({ hold_reason: 'Kündigungsschutzklage' });
    expect((await chair.post(`/persons/${o.employeeId}/anonymise`, {})).body.blockers[0]).toMatch(/wegen eines Verfahrens gesperrt/);
    expect((await chair.post(`/persons/${o.people.member}/anonymise`, {})).body.blockers).toContain('Die Person hat ein laufendes Mandat.');
  });

  it('empties the closed cases of an employee and keeps number, kind and days', async () => {
    await db.insertInto('case_reply').values({ organization_id: o.organizationId, case_id: o.caseId, kind: 'ask_documents', written_on: o.today, reasons_encrypted: encrypt(EMPLOYEE.last), delivered_on: o.today, delivered_to: 'Frau Personal', proof: 'witness', proof_note: `Kopie bei ${EMPLOYEE.last}` }).execute();
    await closeCases();
    const done = await o.as('chair').post(`/persons/${o.employeeId}/anonymise`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const c = await db.selectFrom('council_case').selectAll().where('id', '=', o.caseId).executeTakeFirstOrThrow();
    expect(c).toMatchObject({ case_no: 1, kind: 'hiring', closed_on: o.today, person_id: null, department: null, note_encrypted: null, closed_reason: 'entfernt' });
    expect(c.received_on).not.toBeNull();
    const r = await db.selectFrom('case_reply').selectAll().executeTakeFirstOrThrow();
    expect(r).toMatchObject({ delivered_on: o.today, reasons_encrypted: null, delivered_to: 'entfernt', proof_note: 'entfernt' });
    expect((await db.selectFrom('agenda_item').select('proposal_encrypted').where('id', '=', o.items.hiring).executeTakeFirstOrThrow()).proposal_encrypted).toBeNull();
    // The other item has no case of hers; its wording stays.
    expect((await db.selectFrom('agenda_item').select('proposal_encrypted').where('id', '=', o.items.plain).executeTakeFirstOrThrow()).proposal_encrypted).not.toBeNull();
  });

  it('of a former member keeps the seat and takes the account', async () => {
    const done = await o.as('chair').post(`/persons/${o.people.former}/anonymise`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(await db.selectFrom('mandate').select(['list_label', 'list_place', 'gender', 'end_reason']).where('id', '=', o.mandates.former).executeTakeFirstOrThrow()).toEqual({ list_label: 'A', list_place: 7, gender: null, end_reason: null });
    expect(await db.selectFrom('person_account').select('user_id').where('user_id', '=', o.users.former).execute()).toEqual([]);
    expect((await o.as('former').get('/auth/me')).status).toBe(401);
  });
});

/** A paper on the agenda item of the case, a file on the case and one on a letter. */
async function papers() {
  const org = { organization_id: o.organizationId };
  const reply = (await db.insertInto('case_reply').values({ ...org, case_id: o.caseId, kind: 'ask_documents', written_on: o.today }).returning('id').executeTakeFirstOrThrow()).id;
  const file = async (name: string, on: object, kind: string) => {
    const f = await db.insertInto('file').values({ ...org, sha256: name[0]!.toLowerCase().repeat(64), name, mime_type: 'application/pdf', size_bytes: 3, purpose: 'record' } as never).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('attachment').values({ ...org, file_id: f.id, kind, ...on } as never).execute();
  };
  await file('Bewerbung.pdf', { case_id: o.caseId }, 'request');
  await file('Akte.pdf', { item_id: o.items.hiring }, 'paper');
  await file('Durchschrift.pdf', { reply_id: reply }, 'proof');
}
const names = async () => (await db.selectFrom('file').select('name').orderBy('name').execute()).map((f) => f.name);

describe('papers of the agenda', () => {
  it('are in the report to the person and go when they are anonymised', async () => {
    await papers();
    expect(JSON.stringify(await councilExport(db, o.organizationId, o.employeeId))).toMatch(/Akte\.pdf/);
    await closeCases();
    expect((await o.as('chair').post(`/persons/${o.employeeId}/anonymise`, {})).status).toBe(200);
    expect(await names()).toEqual([]);
  });

  it('stay away after a backup is restored, with the case or alone', async () => {
    await papers();
    const lost = async () => (await db.selectFrom('council_case').select(['person_id', 'note_encrypted', 'closed_on']).where('id', '=', o.caseId).executeTakeFirstOrThrow());
    // The backup is older than the erasure and still has the case open; only the file of erasures knows better.
    await recordCaseErasureFile(o.organizationId, o.caseId, true);
    expect(await replayErasures(db, { warn: () => undefined })).toBe(1);
    expect(await names()).toEqual(['Durchschrift.pdf']);
    expect((await lost()).person_id).toBe(o.employeeId);
    await recordCaseErasureFile(o.organizationId, o.caseId, false);
    expect(await replayErasures(db, { warn: () => undefined })).toBe(1);
    expect(await names()).toEqual([]);
    expect(await lost()).toEqual({ person_id: null, note_encrypted: null, closed_on: null });
    expect(await replayErasures(db, { warn: () => undefined })).toBe(0);
  });
});

describe('the report to a person', () => {
  it('names their cases, answers and mandate, and only theirs', async () => {
    expect(ART15_TABLES).toEqual(expect.arrayContaining(['mandate', 'council_case', 'case_reply']));
    const report = async (who: string) => JSON.stringify(await councilExport(db, o.organizationId, who));
    expect(await report(o.employeeId)).toContain(`${o.year}/001`);
    expect(await report(o.employeeId)).toContain('kennt das Lager');
    expect(await report(o.people.member)).not.toContain(EMPLOYEE.last);
  });
});
