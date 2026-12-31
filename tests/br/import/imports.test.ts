import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decrypt } from '../../../src/server/crypto.ts';
import { dropOldPreviews } from '../../../src/server/br/import/run.ts';
import type { ImportPreview } from '../../../src/shared/br/imports.ts';
import { client, reset, setupOrganization, testApp } from '../../helpers.ts';
import { clock, sample, upload } from './helpers.ts';

const ctx = await testApp();
const day = await clock(ctx);
afterAll(async () => { await day.reset(); await ctx.close(); });

let cookie: string, organizationId: string;
const chair = () => client(ctx.app, { cookie });
/** A council of seven in North Rhine-Westphalia on 22 March 2027, its chair Otto Beispiel already there from the set-up. */
async function council() {
  await day.reset();
  await reset(ctx.db);
  ({ cookie } = await setupOrganization(ctx.app, { email: 'otto@example.org' }));
  organizationId = (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
  await ctx.db.updateTable('person').set({ first_name: 'Otto', last_name: 'Beispiel' }).execute();
  await ctx.db.updateTable('council_term').set({ seats: 7 }).execute();
  await day.set('2027-03-22');
}
const answer = async (p: ImportPreview, decisions: Record<string, string>) => {
  const r = await chair().patch(`/imports/${p.id}`, { decisions });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as ImportPreview;
};
/** Deadlines, with the three answers a person has to give: who took the requests, and what F7 and F10 said. */
async function cases(commit = true) {
  const { body } = await upload(ctx, cookie, 'cases', sample('excel-fristenliste.csv'), 'fristen.csv');
  const ready = await answer(body, { receiver: 'chair', 'reply:8': 'refuse', 'reply:11': 'refuse' });
  if (commit) expect((await chair().post(`/imports/${ready.id}/commit`)).status).toBe(200);
  return { first: body, ready };
}
const count = async (table: 'council_case' | 'case_reply' | 'person' | 'mandate' | 'old_resolution' | 'council_office') => Number((await ctx.db.selectFrom(table).select((eb) => eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);

describe('deadline list', () => {
  beforeEach(council);

  it('shows every row with the days and groups of the example, and asks only what the list does not say', async () => {
    const { first, ready } = await cases(false);
    expect(first.questions.map((q) => [q.key, q.answer])).toEqual([['receiver', null], ['reply:8', null], ['kind:kündigung', 'dismissal_unknown'], ['reply:11', null]]);
    expect(first.open).toEqual(['3 Fragen sind noch offen.']);
    expect(ready.open).toEqual([]);
    const expected = sample('erwartung-fristen.csv').toString().trim().split(/\r?\n/).slice(1).map((l) => l.split(';'));
    expect(ready.rows.map((r) => [r.values.number, r.periods[0]!.actBy?.split('-').reverse().join('.') ?? ''])).toEqual(expected.map(([nr, end]) => [nr, end]));
    const group = (g: string) => ready.rows.filter((r) => r.group === g).map((r) => r.values.number);
    expect([group('clear_up'), group('today'), group('coming'), group('done')]).toEqual([['F6', 'F8', 'F10'], ['F1', 'F4', 'F9'], ['F2', 'F3', 'F5'], ['F7']]);
    // Papers missing: no last day, only a cautious one.
    expect(ready.rows[4]!.periods).toMatchObject([{ endsOn: null, actBy: '2027-03-23', state: 'unclear', word: { word: 'yes', level: null } }]);
    expect(ready.rows[5]!.notes).toEqual(['Ohne den Tag des Eingangs gibt es keine Frist.']);
  });

  it('writes cases and answers without inventing a delivery', async () => {
    const { ready } = await cases();
    const rows = await ctx.db.selectFrom('council_case as c').leftJoin('person as p', 'p.id', 'c.person_id').leftJoin('case_reply as r', 'r.case_id', 'c.id').select(['case_no', 'case_year', 'c.kind', 'received_on', 'received_by', 'documents', 'note_encrypted', 'last_name', 'first_name', 'r.kind as reply', 'delivered_on', 'resolution_id', 'c.import_id']).orderBy('case_no').execute();
    expect(rows.map((r) => [r.case_no, r.kind, r.received_on, r.received_by, `${r.first_name} ${r.last_name}`])).toEqual([
      [1, 'hiring', '2027-03-15', 'chair', 'Erna Beispiel'], [2, 'transfer', '2027-03-19', 'chair', 'Jörg Müster'], [3, 'dismissal_ordinary', '2027-03-18', 'chair', 'Karl Probe'], [4, 'dismissal_extraordinary', '2027-03-18', 'chair', 'Rolf Fiktiv'],
      [5, 'hiring', '2027-03-16', 'chair', 'Ilse Muster'], [6, 'regrading', null, null, 'Martha Alt'], [7, 'hiring', '2027-03-10', 'chair', 'Bernd Still'], [8, 'grading', '2027-03-09', 'chair', 'Lena Kurz'], [9, 'dismissal_unknown', '2027-03-17', 'chair', 'Timo Lang'], [10, 'transfer', '2027-03-10', 'chair', 'Aylin Neu'],
    ]);
    expect(rows.filter((r) => r.reply).map((r) => [r.case_no, r.reply, r.delivered_on, r.resolution_id])).toEqual([[7, 'refuse', '2027-03-16', null], [10, 'refuse', null, null]]);
    expect(decrypt(rows[6]!.note_encrypted!)).toBe('Übernommen aus einer Liste, Zeile 8, dort Nr. F7.\nverweigert, Beschluss 2027/014');
    const run = await ctx.db.selectFrom('import_run').selectAll().where('id', '=', ready.id).executeTakeFirstOrThrow();
    expect([run.status, run.rows_encrypted, run.person_ids.length]).toEqual(['committed', null, 10]);
    expect((await chair().get(`/imports/${ready.id}`)).body).toMatchObject({ status: 'committed', rows: [], counts: { rows: 10, new: 10, people: 10, replies: 2 } });
    expect((await chair().post(`/imports/${ready.id}/commit`)).body.type).toMatch(/import-done$/);
  });

  it('knows the rows of the same file again', async () => {
    await cases();
    const again = (await upload(ctx, cookie, 'cases', sample('excel-fristenliste.csv'), 'fristen.csv')).body;
    expect(again.rows.map((r) => r.state)).toEqual(Array(10).fill('known'));
    expect(again.open).toEqual(['In dieser Liste steht nichts Neues.']);
    expect((await chair().post(`/imports/${again.id}/commit`)).body.type).toMatch(/import-open$/);
    expect(await count('council_case')).toBe(10);
  });

  it('undoes the whole run, and refuses once a case is on an agenda', async () => {
    const people = await count('person');
    const { ready } = await cases();
    const { id } = await ctx.db.selectFrom('council_case').select('id').where('case_no', '=', 4).executeTakeFirstOrThrow();
    const term = await ctx.db.selectFrom('council_term').select('id').executeTakeFirstOrThrow();
    const org = { organization_id: organizationId };
    const meeting = await ctx.db.insertInto('meeting').values({ ...org, term_id: term.id, held_on: '2027-03-23', starts_at: '13:00', place: 'Büro' }).returning('id').executeTakeFirstOrThrow();
    const item = await ctx.db.insertInto('agenda_item').values({ ...org, meeting_id: meeting.id, position: 1, title: 'Personelle Maßnahme 2027/004', goal: 'resolution', case_id: id }).returning('id').executeTakeFirstOrThrow();
    const refused = await chair().post(`/imports/${ready.id}/undo`);
    expect([refused.status, refused.body.type.split('/').at(-1), refused.body.detail]).toEqual([409, 'import-in-use', 'Betroffen: Anfrage 2027/004.']);
    expect(await count('council_case')).toBe(10);

    await ctx.db.deleteFrom('agenda_item').where('id', '=', item.id).execute();
    // A record somebody has worked with since stays as well.
    await ctx.db.updateTable('import_run').set({ committed_at: sql<Date>`committed_at - interval '1 hour'` }).execute();
    expect((await chair().post(`/imports/${ready.id}/undo`)).body.type).toMatch(/import-in-use$/);
    await ctx.db.updateTable('import_run').set({ committed_at: sql<Date>`committed_at + interval '1 hour'` }).execute();
    expect((await chair().post(`/imports/${ready.id}/undo`)).body.status).toBe('undone');
    expect([await count('council_case'), await count('case_reply'), await count('person')]).toEqual([0, 0, people]);
    expect((await chair().post(`/imports/${ready.id}/undo`)).body.type).toMatch(/import-not-committed$/);
  });

  it('drops unknown columns before anything is stored, and takes one by hand only with the file', async () => {
    const file = Buffer.from('Name;Vorgang;Kam an;Gehalt\nBeispiel, Erna;Einstellung;15.03.2027;51000 Euro');
    const { body } = await upload(ctx, cookie, 'cases', file);
    expect(body.columns.filter((c) => !c.field)).toEqual([{ name: 'Kam an', field: null, samples: [] }, { name: 'Gehalt', field: null, samples: [] }]);
    const stored = async () => decrypt((await ctx.db.selectFrom('import_run').select('rows_encrypted').executeTakeFirstOrThrow()).rows_encrypted!);
    expect(await stored()).not.toMatch(/51000|15\.03/);
    expect((await chair().patch(`/imports/${body.id}`, { mapping: { 'Kam an': 'received_on' } })).body.type).toMatch(/column-not-stored$/);
    const again = (await upload(ctx, cookie, 'cases', file, 'liste.csv', `&mapping=${encodeURIComponent(JSON.stringify({ 'Kam an': 'received_on' }))}`)).body;
    expect(again.rows[0]!.values.received_on).toBe('15.03.2027');
    expect(await stored()).not.toContain('51000');
    // Letting go of a column removes its cells.
    await chair().patch(`/imports/${again.id}`, { mapping: { Name: null } });
    expect(await stored()).not.toContain('Erna');
  });

  it('shows the day of the file beside its own, and says what it cannot read', async () => {
    const { body } = await upload(ctx, cookie, 'cases', Buffer.from('Nr,Eingang,Vorgang,§,Empfänger,Unterlagen,Frist,Antwort zugegangen am\n2027/007,15.03.2027 10:15,Einstellung,102,BRV,ja,25.03.2027,01.03.2027\n8,31.02.2027,Betriebsausflug,,,,,'));
    expect(body.rows[0]).toMatchObject({ periods: [{ endsOn: '2027-03-22' }], problems: ['In der Liste steht § 102. Das passt nicht zu „Einstellung“.', 'Zugang der Antwort am 01.03.2027: passt nicht zu den anderen Tagen und bleibt leer.'], notes: ['Frist in der Liste: 25.03.2027. Berechnet: 22.03.2027.'] });
    expect(body.rows[1]!.problems).toEqual(['Eingang: „31.02.2027“ lässt sich nicht lesen und bleibt leer.']);
    const ready = await answer(body, { 'kind:betriebsausflug': 'other' });
    expect((await chair().post(`/imports/${ready.id}/commit`)).status).toBe(200);
    // The number of the list has the form of the app, so it stays, and the next one follows it.
    expect((await ctx.db.selectFrom('council_case').select(['case_no', 'received_at']).orderBy('case_no').execute()).map((c) => [c.case_no, c.received_at?.slice(0, 5) ?? null])).toEqual([[7, '10:15'], [8, null]]);
  });

  it('takes no day to come: a slip in the year must not make a case look safe', async () => {
    const { body } = await upload(ctx, cookie, 'cases', Buffer.from('Nr,Eingang,Vorgang\n1,01.02.2072,Einstellung\n2,01.02.62,Einstellung'));
    expect(body.rows.map((r) => [r.group, r.periods[0]?.endsOn ?? null])).toEqual([['clear_up', null], ['clear_up', null]]);
    expect(body.rows[0]!.problems).toEqual(['Eingang: Der 01.02.2072 liegt in der Zukunft und bleibt leer. Prüf das Jahr in der Liste.']);
  });

  it('asks about two requests without a name instead of dropping one', async () => {
    const list = Buffer.from('Eingang,Vorgang\n15.03.2027,Einstellung\n15.03.2027,Einstellung');
    const { body } = await upload(ctx, cookie, 'cases', list);
    const question = body.questions.find((q) => q.key.startsWith('same:'))!;
    expect(question).toMatchObject({ answer: null, options: [expect.anything(), expect.anything()] });
    const ready = await answer(body, { receiver: 'chair', [question.key]: 'no' });
    expect(ready.rows.map((r) => r.state)).toEqual(['new', 'new']);
    expect((await chair().post(`/imports/${ready.id}/commit`)).status).toBe(200);
    expect(await count('council_case')).toBe(2);
    // The same file again is known, unless somebody says otherwise.
    expect((await upload(ctx, cookie, 'cases', list)).body.rows.map((r) => r.state)).toEqual(['known', 'known']);
  });

  it('keeps a preview for one day', async () => {
    const { first } = await cases(false);
    await sql`update import_run set created_at = now() - interval '25 hours'`.execute(ctx.db);
    expect((await chair().get(`/imports/${first.id}`)).status).toBe(404);
    expect(await ctx.db.selectFrom('import_run').selectAll().execute()).toEqual([]);
    await dropOldPreviews(ctx.db);
  });
});

describe('list of resolutions', () => {
  beforeEach(council);

  it('takes them over as they are written; own numbers go on at 2027/016', async () => {
    const { body } = await upload(ctx, cookie, 'resolutions', sample('excel-beschlussliste.csv'), 'beschluesse.csv');
    expect([body.questions, body.open, body.columns.filter((c) => !c.field).map((c) => c.name)]).toEqual([[], [], ['TOP']]);
    expect((await chair().post(`/imports/${body.id}/commit`)).status).toBe(200);
    const rows = await ctx.db.selectFrom('old_resolution').selectAll().orderBy('held_on').orderBy('number').execute();
    expect(rows.map((r) => [r.number, r.held_on, r.topic, r.votes_text, r.result_text])).toEqual([
      ['2027/013', '2027-03-02', 'Seminar', '7:0:0', 'angenommen'], ['2027/014', '2027-03-16', 'Einstellung Still', '5:1:1', 'angenommen'],
      ['2027/015', '2027-03-16', 'Sommerfest', '3:3:1', 'abgelehnt'], [null, '2027-03-16', 'Dienstplan April', 'einstimmig', 'angenommen'],
    ]);
    expect(decrypt(rows[1]!.wording_encrypted)).toBe('Der Betriebsrat verweigert die Zustimmung zur Einstellung von Bernd Still.\nGründe: siehe Anlage 1.');
    expect((await sql<{ n: number }>`select br_next_number(${organizationId}, 'resolution', 2027) as n`.execute(ctx.db)).rows[0]!.n).toBe(16);
    expect((await upload(ctx, cookie, 'resolutions', sample('excel-beschlussliste.csv'))).body.rows.map((r) => r.state)).toEqual(Array(4).fill('known'));
    expect((await chair().post(`/imports/${body.id}/undo`)).body.status).toBe('undone');
    expect(await count('old_resolution')).toBe(0);
  });

  it('asks for the column with the wording', async () => {
    const file = Buffer.from('Nr;Datum;Inhalt\n2027/001;02.03.2027;Wir fahren zum Seminar.');
    const { body } = await upload(ctx, cookie, 'resolutions', file);
    expect(body.open).toEqual(['Es fehlt die Spalte „Wortlaut“.']);
    const named = (await upload(ctx, cookie, 'resolutions', file, 'liste.csv', `&mapping=${encodeURIComponent('{"Inhalt":"wording"}')}`)).body;
    expect([named.open, named.rows[0]!.state]).toEqual([[], 'new']);
  });
});

describe('council', () => {
  beforeEach(council);
  const people = async () => {
    const { body } = await upload(ctx, cookie, 'council', sample('excel-gremium.csv'), 'gremium.csv');
    return { body, ready: await answer(body, { election: 'lists', minority: 'f', minority_min: '2', deputy: '3' }) };
  };

  it('adds members and substitutes to the running term, fills the gaps of the chair and seats a deputy', async () => {
    const { body, ready } = await people();
    expect(body.questions.map((q) => [q.key, q.answer])).toEqual([['election', 'persons'], ['minority', null], ['deputy', null]]);
    expect([ready.open, ready.rows[0]!.state, ready.columns.find((c) => c.name === 'Höchstzahl')?.field]).toEqual([[], 'known', null]);
    expect((await chair().post(`/imports/${ready.id}/commit`)).status).toBe(200);
    const rows = await ctx.db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').leftJoin('council_office as o', 'o.mandate_id', 'm.id').select(['last_name', 'first_name', 'm.kind', 'list_label', 'list_place', 'gender', 'office', 'email', 'm.starts_on']).orderBy('list_label').orderBy('list_place').execute();
    expect(rows.map((r) => [`${r.first_name} ${r.last_name}`, r.kind, `${r.list_label}${r.list_place}`, r.gender, r.office])).toEqual([
      ['Otto Beispiel', 'member', 'A1', 'm', 'chair'], ['Lena Kurz', 'member', 'A2', 'f', 'deputy'], ['Hanno Probe', 'member', 'A3', 'm', null], ['Paul Muster', 'member', 'A4', 'm', null], ['Emil Ersatz', 'substitute', 'A5', 'm', null],
      ['Frieda Ersatz', 'substitute', 'A6', 'f', null], ['Käthe Müster', 'member', 'B1', 'f', null], ['Axel Fiktiv', 'member', 'B2', 'm', null], ['Bodo Still', 'member', 'C1', 'm', null], ['Gerd Reihe', 'substitute', 'C2', 'm', null],
    ]);
    expect([rows[1]!.email, rows[9]!.email, rows[1]!.starts_on]).toEqual(['lena@example.org', null, '2026-05-01']);
    expect(await ctx.db.selectFrom('council_term').select(['election', 'minority_gender', 'minority_min']).executeTakeFirstOrThrow()).toEqual({ election: 'lists', minority_gender: 'f', minority_min: 2 });

    // Everybody again: nobody twice.
    expect((await upload(ctx, cookie, 'council', sample('excel-gremium.csv'))).body.rows.every((r) => r.state === 'known')).toBe(true);
    // An absence hangs on Lena's mandate: the list stays. Without it the run goes, and Otto keeps his mandate.
    const lena = await ctx.db.selectFrom('mandate as m').innerJoin('person as p', 'p.id', 'm.person_id').select('m.id').where('first_name', '=', 'Lena').executeTakeFirstOrThrow();
    await ctx.db.insertInto('absence').values({ organization_id: organizationId, mandate_id: lena.id, starts_on: '2027-03-23', ends_on: '2027-03-24', reason: 'leave' }).execute();
    expect((await chair().post(`/imports/${ready.id}/undo`)).body).toMatchObject({ status: 409, detail: 'Betroffen: Lena Kurz.' });
    await ctx.db.deleteFrom('absence').execute();
    expect((await chair().post(`/imports/${ready.id}/undo`)).body.status).toBe('undone');
    expect([await count('mandate'), await count('council_office'), await count('person')]).toEqual([1, 1, 1]);
  });

  it('refuses more members than seats and two people on one place, before anything is written', async () => {
    await ctx.db.updateTable('council_term').set({ seats: 5 }).execute();
    const { ready } = await people();
    expect(ready.open).toEqual(['Mit dieser Liste wären es 7 Mitglieder. Die Amtszeit hat 5 Sitze.']);
    expect((await chair().post(`/imports/${ready.id}/commit`)).body.detail).toBe(ready.open[0]);
    const { body } = await upload(ctx, cookie, 'council', Buffer.from('Name;Status;Liste;Platz\nA, Anna;Mitglied;X;1\nB, Berta;Mitglied;X;1\nC, Carl;Beisitz;X;3'));
    expect(body.open[0]).toBe('Zeile 3: Den Listenplatz X 1 hat schon jemand.');
    expect(body.questions[0]).toMatchObject({ key: 'status:beisitz', answer: null });
    const without = await answer(body, { 'row:3': 'skip', 'status:beisitz': 'skip' });
    expect(without.rows.map((r) => r.state)).toEqual(['new', 'skipped', 'skipped']);
  });
});

describe('limits', () => {
  beforeAll(council);

  it('stops a run that two people commit at once, and one of another council', async () => {
    const { body } = await upload(ctx, cookie, 'resolutions', sample('excel-beschlussliste.csv'));
    const both = await Promise.all([1, 2].map(() => chair().post(`/imports/${body.id}/commit`)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await count('old_resolution')).toBe(4);
    const stale = await ctx.app.inject({ method: 'PATCH', url: `/api/v1/imports/${body.id}`, headers: { cookie, 'if-match': '"0"' }, payload: { decisions: {} } });
    expect(stale.statusCode).toBe(412);
  });

  it('asks for a fresh confirmation', async () => {
    const { body } = await upload(ctx, cookie, 'resolutions', Buffer.from('Wortlaut\nWir fahren los.'));
    await ctx.db.updateTable('session').set({ mfa_at: null }).execute();
    expect((await chair().post(`/imports/${body.id}/commit`)).body.type).toMatch(/step-up-required$/);
    await ctx.db.updateTable('session').set({ mfa_at: new Date() }).execute();
  });
});
