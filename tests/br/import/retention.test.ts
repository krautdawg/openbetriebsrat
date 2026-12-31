import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../../../src/server/config.ts';
import { encrypt, decrypt } from '../../../src/server/crypto.ts';
import { retentionProposals } from '../../../src/server/br/retention.ts';
import { conceptSections, type ConceptSettings, registerTextOf } from '../../../src/server/pdf/br/concept.ts';
import { reset, testApp } from '../../helpers.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil } from '../fixtures.ts';
import { clock } from './helpers.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-retention-'));
const ctx = await testApp();
const day = await clock(ctx);
afterAll(async () => { await day.reset(); await ctx.close(); });

let o: ExampleCouncil;
beforeEach(async () => {
  await day.reset();
  await reset(ctx.db);
  o = await exampleCouncil(ctx);
});
/** A closed case of a person of its own, so that nothing else hangs on them. */
let no = 100;
async function closed(kind: string, closedOn: string, values: object = {}, last = 'Alleinfall') {
  const person = await ctx.db.insertInto('person').values({ organization_id: o.organizationId, first_name: 'Ida', last_name: last }).returning('id').executeTakeFirstOrThrow();
  const id = await o.addCase(++no, '2027-03-15', { kind, person_id: person.id, closed_on: closedOn, closed_as: 'no_statement', closed_reason: 'Ida hat zurückgezogen', calculation: '{}', ...values });
  return { id, person: person.id, number: `${o.year}/${no}` };
}
const due = async (on: string) => { await day.set(on); return (await retentionProposals(ctx.db, o.organizationId)).map((p) => [p.number, p.dueOn, p.reason]); };
async function attach(caseId: string, sha: string) {
  const f = await ctx.db.insertInto('file').values({ organization_id: o.organizationId, sha256: sha.repeat(64), name: 'Bewerbung.pdf', mime_type: 'application/pdf', size_bytes: 3 } as never).returning('id').executeTakeFirstOrThrow();
  await ctx.db.insertInto('attachment').values({ organization_id: o.organizationId, file_id: f.id, case_id: caseId, kind: 'request' }).execute();
  return f.id;
}

describe('proposals to the day', () => {
  it('six months after closing, seven after the dismissal arrived, and again six months after "Behalten"', async () => {
    const hiring = await closed('hiring', '2027-03-22'), dismissal = await closed('dismissal_ordinary', '2027-03-22', { dismissed_on: '2027-03-31' }), unknown = await closed('dismissal_extraordinary', '2027-03-22');
    await closed('transfer', '2027-03-22', { hold_reason: 'Klage beim Arbeitsgericht' });
    expect(await due('2027-09-21')).toEqual([]);
    expect(await due('2027-09-22')).toEqual([[hiring.number, '2027-09-22', 'six_months_after_closing'], [unknown.number, '2027-09-22', 'dismissal_day_missing']]);
    expect((await due('2027-10-30')).some(([n]) => n === dismissal.number)).toBe(false);
    expect(await due('2027-10-31')).toContainEqual([dismissal.number, '2027-10-31', 'seven_months_after_dismissal']);

    await day.set('2027-11-01');
    expect((await o.as('member').post(`/cases/${dismissal.id}/keep`, { reason: 'x' })).status).toBe(400);
    const kept = await o.as('member').post(`/cases/${dismissal.id}/keep`, { reason: 'Ida prüft eine Klage' });
    expect(kept.body).toMatchObject({ dueOn: '2028-05-01', reason: 'kept_before' });
    // The reason goes with the case; the log knows only the day.
    const row = await ctx.db.selectFrom('council_case').select('note_encrypted').where('id', '=', dismissal.id).executeTakeFirstOrThrow();
    expect(decrypt(row.note_encrypted!)).toMatch(/\nBehalten am 01\.11\.2027: Ida prüft eine Klage$/);
    expect(JSON.stringify(await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'case.kept').execute())).not.toContain('Klage');
    expect((await due('2028-04-30')).some(([n]) => n === dismissal.number)).toBe(false);
    expect(await due('2028-05-01')).toContainEqual([dismissal.number, '2028-05-01', 'kept_before']);
    const page = (await o.as('member').get('/retention')).body;
    expect(page.held).toEqual([expect.objectContaining({ holdReason: 'Klage beim Arbeitsgericht' })]);
    expect(JSON.stringify(page)).not.toContain('Alleinfall');
  });

  it('the papers of a hiring as soon as the case is closed, and only them', async () => {
    const c = await closed('hiring', '2027-03-22'), transfer = await closed('transfer', '2027-03-22');
    const file = await attach(c.id, 'a');
    await attach(transfer.id, 'b');
    expect(await due('2027-03-22')).toEqual([[c.number, '2027-03-22', 'hiring_files']]);
    // A click on the whole case is refused until it is due itself.
    expect((await o.as('chair').post(`/cases/${c.id}/erase`)).body.type).toMatch(/case-not-due$/);
    expect((await o.as('chair').post(`/cases/${c.id}/erase`, { only: 'files' })).body).toMatchObject({ files: 1, personAnonymised: false });
    expect(await ctx.db.selectFrom('file').select('id').where('id', '=', file).execute()).toEqual([]);
    expect((await ctx.db.selectFrom('council_case').select(['person_id', 'erased_at']).where('id', '=', c.id).executeTakeFirstOrThrow())).toEqual({ person_id: c.person, erased_at: null });
    expect(await due('2027-03-23')).toEqual([]);
    expect(await ctx.db.selectFrom('erasure_log').select(['case_id', 'files_only', 'person_id']).execute()).toEqual([{ case_id: c.id, files_only: true, person_id: null }]);
  });
});

describe('erasing', () => {
  it('empties the case, keeps number, kind and days, and anonymises somebody nobody else needs', async () => {
    const c = await closed('hiring', '2027-03-22');
    await attach(c.id, 'c');
    await day.set('2027-09-22');
    expect((await o.as('member').post(`/cases/${c.id}/erase`)).status).toBe(403);
    const r = await o.as('chair').post(`/cases/${c.id}/erase`);
    expect([r.status, r.body]).toEqual([200, { number: c.number, kind: 'hiring', personAnonymised: true, files: 1 }]);
    const row = await ctx.db.selectFrom('council_case').selectAll().where('id', '=', c.id).executeTakeFirstOrThrow();
    expect([row.kind, row.received_on, row.closed_on, row.person_id, row.note_encrypted, row.department, row.closed_reason]).toEqual(['hiring', '2027-03-15', '2027-03-22', null, null, null, 'entfernt']);
    expect((await ctx.db.selectFrom('person').select(['first_name', 'last_name']).where('id', '=', c.person).executeTakeFirstOrThrow())).toEqual({ first_name: null, last_name: 'Anonymisiert' });
    const log = await ctx.db.selectFrom('audit_event').selectAll().where('entity_id', '=', c.id).execute();
    expect(log.map((e) => e.action)).toContain('case.erased');
    // For exports that run meanwhile and backups that come back.
    expect((await ctx.db.selectFrom('erasure_log').select(['case_id', 'files_only', 'person_id']).execute()).map((e) => [e.case_id, e.files_only, e.person_id])).toEqual(expect.arrayContaining([[c.id, false, null], [null, false, c.person]]));
    expect(await readFile(join(config.filesDir, 'erasure-log.jsonl'), 'utf8')).toContain(c.id);
    expect(await due('2028-09-22')).not.toContainEqual(expect.arrayContaining([c.number]));
    expect((await o.as('chair').post(`/cases/${c.id}/erase`)).body.type).toMatch(/case-erased$/);
  });

  it('keeps a person with another case, and refuses open and held cases', async () => {
    const c = await closed('transfer', '2027-03-22', { person_id: o.employeeId });
    await day.set('2027-09-22');
    expect((await o.as('chair').post(`/cases/${c.id}/erase`)).body.personAnonymised).toBe(false);
    expect((await ctx.db.selectFrom('person').select('last_name').where('id', '=', o.employeeId).executeTakeFirstOrThrow()).last_name).toBe(EMPLOYEE.last);
    expect((await o.as('chair').post(`/cases/${o.caseId}/erase`)).body.type).toMatch(/case-not-due$/);
    const held = await closed('transfer', '2027-03-22', { hold_reason: 'Klage', note_encrypted: encrypt('x') });
    for (const [path, body] of [['erase', undefined], ['keep', { reason: 'Klage läuft' }]] as const) expect((await o.as('chair').post(`/cases/${held.id}/${path}`, body)).body.type).toMatch(/case-held$/);
    await ctx.db.updateTable('session').set({ mfa_at: null }).execute();
    expect((await o.as('chair').post(`/cases/${held.id}/erase`)).body.type).toMatch(/step-up-required$/);
  });
});

describe('concept paper', () => {
  const S: ConceptSettings = { employerName: 'Beispielwerk GmbH', establishment: 'Werk Nord', hostingShape: 'employer', factorForCases: true, agentsResolutionOn: null };
  const text = (s: ConceptSettings) => JSON.stringify(conceptSections(s)) + registerTextOf(s);

  it('says who runs the server and who can read there, and follows the settings', () => {
    expect(text(S)).toContain('Wer ihn dort verwaltet, kann technisch an alle Daten des Betriebsrats kommen.');
    expect(text({ ...S, hostingShape: 'host' })).toContain('Ein Dienstleister betreibt den Server.');
    expect(text({ ...S, hostingShape: 'host' })).not.toContain('Der Server steht beim Arbeitgeber.');
    expect(text({ ...S, factorForCases: false })).toContain('zurzeit aber nicht vorgeschrieben');
    expect(text({ ...S, agentsResolutionOn: '2027-03-01' })).toContain('am 01.03.2027 beschlossen');
    // Words the product never uses (legal.md 7): no legal effect is promised.
    expect(text(S)).not.toMatch(/rechtssicher|gerichtsfest|konform|Ende-zu-Ende|Frist gewahrt/i);
  });

  it('comes as a PDF in the name of the council, also for a member', async () => {
    const r = await ctx.app.inject({ url: '/api/v1/council/concept.pdf', headers: { cookie: o.cookies.member } });
    expect([r.statusCode, r.headers['content-type'], r.rawPayload.toString('latin1', 0, 5)]).toEqual([200, 'application/pdf', '%PDF-']);
    await sql`update council_settings set hosting_shape = 'host'`.execute(ctx.db);
    expect((await o.as('member').get('/council/register-text')).body.text).toMatch(/§ 79a BetrVG[\s\S]*Dienstleister für den Betrieb des Servers/);
  });
});
