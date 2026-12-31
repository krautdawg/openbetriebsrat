import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { workdayBefore } from '../../shared/br/deadline.ts';
import type { CaseInput } from '../../shared/br/cases.ts';
import type { CouncilPage } from '../../shared/br/council.ts';
import type { MeetingDetail } from '../../shared/br/meetings.ts';
import { addDays } from '../../shared/dates.ts';
import { buildApp } from '../app.ts';
import { hashPassword } from '../auth/password.ts';
import type { Db } from '../db.ts';
import { MIGRATIONS_TABLE } from '../migrate.ts';
import { orgToday } from '../tenant.ts';
import { DEMO_LOGIN, DEMO_SEED_KEY, DEMO_STAFF_LOGIN, DEMO_STAND_IN_LOGIN } from './login.ts';

export { DEMO_LOGIN };

const ORG = 'Betriebsrat Beispielwerk';
const SINCE = '2026-05-01';
/** The invented council of the specification (design section 8): seven seats, three lists, at least two women. Otto is the chair. */
const SEATS = [
  ['Käthe', 'Münster', 'member', 'B', 1, 'f'], ['Lena', 'Kurz', 'member', 'A', 2, 'f'], ['Hanno', 'Probe', 'member', 'A', 3, 'm'], ['Paul', 'Muster', 'member', 'A', 4, 'm'], ['Axel', 'Fiktiv', 'member', 'B', 2, 'm'], ['Bodo', 'Still', 'member', 'C', 1, 'm'],
  ['Emil', 'Folgt', 'substitute', 'A', 5, 'm'], ['Frieda', 'Danach', 'substitute', 'A', 6, 'f'], ['Gerd', 'Reihe', 'substitute', 'C', 2, 'm'], ['Sina', 'Beistand', 'sbv', null, null, null],
] as const;

/** Empties every table (demo instances only). Audit rows are append-only, so triggers are bypassed for this one statement. */
export async function wipe(db: Db) {
  const tables = await sql<{ t: string }>`select tablename as t from pg_tables where schemaname = 'public' and tablename <> ${MIGRATIONS_TABLE}`.execute(db);
  await db.transaction().execute(async (tx) => {
    await sql`set local session_replication_role = replica`.execute(tx);
    await sql.raw(`truncate ${tables.rows.map((r) => `"${r.t}"`).join(', ')} cascade`).execute(tx);
  });
}

/**
 * Seeds the demo council: ten requests in every state, one signed and one open session, a meeting tomorrow. Everything goes
 * through the public API and its rules, on days counted from today, so each reset looks like a normal day. Only what the
 * API refuses on purpose is written directly: accounts without an invitation mail, and invitations of the past.
 * Refuses when the instance holds a real organisation.
 */
export async function seedDemo(db: Db, opts: { reset?: boolean } = {}) {
  const org = await db.selectFrom('organization').select(['id', 'is_demo']).executeTakeFirst();
  if (org && !org.is_demo) throw new Error('Diese Instanz enthält echte Daten. Die Demo wird hier nicht geladen.');
  if (org && !opts.reset) throw new Error('Die Demo ist schon geladen. Zum Zurücksetzen: --reset');
  if (org) await wipe(db);

  const app = await buildApp(db, { serveWeb: false, authRateLimit: 1_000_000, demoSeed: true });
  await app.ready();
  try {
    // The key marks the organisation as demo inside the setup transaction; in demo mode nobody else may run setup.
    const setup = await app.inject({ method: 'POST', url: '/api/v1/setup', headers: { 'x-demo-seed': DEMO_SEED_KEY }, payload: { organizationName: ORG, name: 'Otto Beispiel', ...DEMO_LOGIN } });
    if (setup.statusCode !== 201 && setup.statusCode !== 200) throw new Error(`Setup fehlgeschlagen: ${setup.body}`);
    const cookie = String(setup.headers['set-cookie']).split(';')[0]!;
    const call = async <T = { id: string }>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, payload?: unknown): Promise<T> => {
      const r = await app.inject({ method, url: `/api/v1${url}`, headers: { cookie, ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}), ...(method === 'PATCH' || method === 'PUT' ? { 'if-match': '*' } : {}) }, ...(method === 'GET' ? {} : { payload: (payload ?? {}) as object }) });
      if (r.statusCode >= 400) throw new Error(`${method} ${url}: ${r.statusCode} ${r.body}`);
      return (String(r.headers['content-type']).includes('json') ? r.json() : null) as T;
    };
    const organizationId = (await db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
    const today = await orgToday(db, organizationId);
    const day = (n: number) => addDays(today, n), workday = (d: string) => workdayBefore(d, { land: 'NW' });
    await call('PATCH', '/organization', { street: 'Am Markt 1', postalCode: '12345', city: 'Beispielstadt', email: 'betriebsrat@beispielwerk.example', mailFromName: ORG });
    await call('POST', '/council/setup', {
      office: 'chair', employerName: 'Beispielwerk GmbH', establishment: 'Werk Nord', land: 'NW', overTwenty: true, hostingShape: 'council',
      term: { seats: 7, election: 'lists', minorityGender: 'f', minorityMin: 2, startsOn: SINCE, regularEndOn: '2030-05-31' },
    });

    // The council.
    const { term, mandates: [own] } = await call<CouncilPage>('GET', '/council');
    await call('PATCH', `/mandates/${own!.id}`, { listLabel: 'A', listPlace: 1, gender: 'm' });
    const seat = { Otto: own!.id } as Record<'Otto' | (typeof SEATS)[number][0], string>;
    for (const [firstName, lastName, kind, listLabel, listPlace, gender] of SEATS) {
      seat[firstName] = (await call('POST', '/mandates', { termId: term!.id, person: { firstName, lastName }, kind, startsOn: SINCE, ...(listLabel && { listLabel, listPlace, gender }) })).id;
    }
    await db.insertInto('council_office').values({ organization_id: organizationId, mandate_id: seat.Käthe, office: 'deputy', starts_on: SINCE }).execute();
    for (const [login, name, first] of [[DEMO_STAFF_LOGIN, 'Lena Kurz', 'Lena'], [DEMO_STAND_IN_LOGIN, 'Emil Folgt', 'Emil']] as const) {
      const user = await db.insertInto('app_user').values({ organization_id: organizationId, email: login.email, name, password_hash: await hashPassword(login.password) }).returning('id').executeTakeFirstOrThrow();
      const { person_id } = await db.selectFrom('mandate').select('person_id').where('id', '=', seat[first]).executeTakeFirstOrThrow();
      await db.insertInto('person_account').values({ organization_id: organizationId, person_id, user_id: user.id }).execute();
    }
    await sql`update council_settings set agents_enabled_at = now(), agents_resolution_on = ${SINCE}, agents_enabled_by = (select id from app_user where email = ${DEMO_LOGIN.email})`.execute(db);

    // Three meetings: a signed one last week, one that is running today, one tomorrow.
    const last = workday(day(-7)), tomorrow = day(1);
    const meeting = async (heldOn: string, startsAt: string) => (await call('POST', '/meetings', { heldOn, startsAt, place: 'Betriebsratsbüro' })).id;
    const item = async (meetingId: string, title: string, goal: 'information' | 'discussion' | 'resolution', proposal?: string) => (await call('POST', `/meetings/${meetingId}/items`, { title, goal, ...(proposal && { proposal }) })).id;
    const lastMeeting = await meeting(today, '13:00'), running = await meeting(today, '08:00'), next = await meeting(tomorrow, '13:00');
    /** As if invited some days ago, without a mail. */
    const invited = async (meetingId: string, on: string) => {
      const at = new Date(`${on}T08:00:00Z`);
      await db.updateTable('agenda_item').set({ announced_at: at }).where('meeting_id', '=', meetingId).execute();
      await db.updateTable('participant').set({ invited_at: at, channel: 'email' }).where('meeting_id', '=', meetingId).execute();
      await db.updateTable('meeting').set({ invited_at: at }).where('id', '=', meetingId).execute();
    };
    const opened = async (meetingId: string, begunAt: string) => {
      await call('POST', `/meetings/${meetingId}/session`, { begunAt });
      const { participants = [] } = await call<MeetingDetail>('GET', `/meetings/${meetingId}`);
      await call('PUT', `/meetings/${meetingId}/attendance`, participants.map((p) => ({ participantId: p.id, present: true, mode: 'room' })));
    };

    // Ten requests, oldest first, because the numbers follow. Those that must fall due today may arrive on a weekend.
    const ask = async (body: CaseInput) => (await call('POST', '/cases', { receivedAt: '10:15', receivedBy: 'chair', documents: 'complete', responsibleMandateId: seat.Otto, ...body })).id;
    const onAgenda = async (caseId: string, meetingId: string) => (await call<{ itemId: string }>('POST', `/cases/${caseId}/agenda`, { meetingId })).itemId;
    await ask({ kind: 'grading', person: { firstName: 'Nora', lastName: 'Klein' }, department: 'Versand', receivedOn: workday(day(-13)) });
    const refused = await ask({ kind: 'hiring', person: { firstName: 'Bernd', lastName: 'Ruhig' }, department: 'Montage', receivedOn: workday(addDays(last, -3)) });
    const unproven = await ask({ kind: 'transfer', person: { firstName: 'Aylin', lastName: 'Neu' }, department: 'Lager', receivedOn: workday(addDays(last, -3)) });
    const dueToday = await ask({ kind: 'hiring', person: { firstName: 'Erna', lastName: 'Beispielfrau' }, department: 'Lager', receivedOn: day(-7), note: 'Die Stelle war im Betrieb nicht ausgeschrieben.' });
    const papers = await ask({ kind: 'hiring', person: { firstName: 'Ilse', lastName: 'Mustermann' }, department: 'Einkauf', receivedOn: day(-5), documents: 'incomplete', documentsNote: 'Die Unterlagen der anderen Bewerber fehlen.' });
    const withNotice = await ask({ kind: 'dismissal_ordinary', person: { firstName: 'Karl', lastName: 'Versuch' }, department: 'Montage', receivedOn: day(-4), receivedAt: '19:40' });
    const withoutNotice = await ask({ kind: 'dismissal_extraordinary', person: { firstName: 'Rolf', lastName: 'Erfunden' }, department: 'Versand', receivedOn: day(-3) });
    await ask({ kind: 'dismissal_unknown', person: { firstName: 'Timo', lastName: 'Lang' }, receivedOn: day(-2) });
    const paul = await db.selectFrom('mandate').select('person_id').where('id', '=', seat.Paul).executeTakeFirstOrThrow();
    const transfer = await ask({ kind: 'transfer', person: { id: paul.person_id }, department: 'Montage', receivedOn: day(-1), affectedMandateId: seat.Paul });
    await call('POST', '/cases', { kind: 'regrading', person: { firstName: 'Martha', lastName: 'Alt' }, documents: 'complete', note: 'Lag im Fach, ohne Eingangsstempel.' });

    // Last week: two refusals, minutes signed. One letter arrived, for the other nobody can show it.
    await item(lastMeeting, 'Bericht des Vorsitzes', 'information');
    const items = [await onAgenda(refused, lastMeeting), await onAgenda(unproven, lastMeeting)];
    await call('PATCH', `/meetings/${lastMeeting}`, { heldOn: last });
    await invited(lastMeeting, addDays(last, -2));
    await opened(lastMeeting, '13:00');
    const report = (await call<MeetingDetail>('GET', `/meetings/${lastMeeting}`)).items[0]!.id;
    await call('PUT', `/agenda-items/${report}/result`, { text: 'Der Vorsitz berichtet über das Gespräch mit der Werkleitung zu den Pausenzeiten.' });
    const refuse = async (caseId: string, itemId: string, yes: number, no: number, abstained: number, grounds: number[], reasons: string) => {
      const { id, number } = await call<{ id: string; number: string }>('POST', `/agenda-items/${itemId}/resolutions`, { wording: 'Der Betriebsrat verweigert die Zustimmung. Die Gründe stehen in Anlage 1.', yes, no, abstained });
      return { number, reply: (await call('POST', `/cases/${caseId}/replies`, { kind: 'refuse', resolutionId: id, grounds, reasons })).id };
    };
    const first = await refuse(refused, items[0]!, 5, 1, 1, [5], 'Die Stelle wurde im Betrieb nicht ausgeschrieben.');
    await db.updateTable('case_reply').set({ written_on: last }).where('id', '=', first.reply).execute();
    await call('PUT', `/replies/${first.reply}/delivery`, { deliveredOn: last, deliveredAt: '15:40', deliveredTo: 'Frau Personal, Personalabteilung', proof: 'receipt_signed', proofNote: 'Kopie mit Unterschrift im Ordner Personelles.' });
    const second = await refuse(unproven, items[1]!, 4, 2, 1, [4], 'Der Arbeitsweg verlängert sich um eine Stunde. Einen Ausgleich bietet der Arbeitgeber nicht an.');
    await db.updateTable('case_reply').set({ written_on: last }).where('id', '=', second.reply).execute();
    await call('PATCH', `/meetings/${lastMeeting}/minutes`, { endedAt: '14:25', writerMandateId: seat.Lena });
    await call('POST', `/meetings/${lastMeeting}/minutes/print`);
    await call('PUT', `/meetings/${lastMeeting}/minutes/signature`, { signedOn: last, chairId: seat.Otto, secondId: seat.Lena, originalPlace: 'Ordner Niederschriften, Betriebsratsbüro' });

    // Today: the first request is decided, its letter waits to be handed over; the second is still to be voted on.
    const firstToday = await onAgenda(dueToday, running);
    await onAgenda(withoutNotice, running);
    await item(running, 'Pausenraum', 'discussion');
    await invited(running, day(-3));
    await opened(running, '08:00');
    await refuse(dueToday, firstToday, 5, 1, 1, [5], 'Die Stelle wurde im Betrieb nicht ausgeschrieben.');

    // Tomorrow: Hanno is on leave, Emil comes in his place; Paul's own case has no stand-in yet, so the check list has a gap.
    await onAgenda(transfer, next);
    await call('PATCH', `/agenda-items/${await onAgenda(withNotice, next)}`, { proposal: 'Der Betriebsrat widerspricht der ordentlichen Kündigung. Die Gründe stehen in Anlage 1.' });
    await call('PATCH', `/agenda-items/${await onAgenda(papers, next)}`, { proposal: 'Der Betriebsrat fordert die fehlenden Unterlagen an.' });
    await item(next, 'Betriebsausflug', 'resolution', 'Der Betriebsrat beteiligt sich an der Vorbereitung des Betriebsausflugs.');
    await call('POST', '/absences', { mandateId: seat.Hanno, startsOn: tomorrow, endsOn: day(8), reason: 'leave' });
    const people = (await call<MeetingDetail>('GET', `/meetings/${next}`)).participants ?? [];
    await call('POST', `/participants/${people.find((p) => p.mandateId === seat.Hanno)!.id}/stand-in`, { mandateId: seat.Emil });
    await invited(next, day(-1));
    for (const who of ['Käthe', 'Lena', 'Axel'] as const) await call('PUT', `/participants/${people.find((p) => p.mandateId === seat[who])!.id}/reply`, { reply: 'yes' });

    await call('POST', '/folders', { name: 'Geschäftsordnung' });
    await call('POST', '/folders', { name: 'Betriebsvereinbarungen' });
    await call('POST', '/tasks', { title: 'Raum für die Sitzung morgen herrichten', dueOn: today });
    await call('POST', '/tasks', { title: 'Geschäftsordnung durchsehen', note: 'Regel zu Videositzungen fehlt noch.' });
    return { cases: 10 };
  } finally {
    await app.close();
  }
}
