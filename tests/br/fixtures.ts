import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { addDays } from '../../src/shared/dates.ts';
import { hashPassword } from '../../src/server/auth/password.ts';
import { encrypt } from '../../src/server/crypto.ts';
import { orgToday } from '../../src/server/tenant.ts';
import { client, setupOrganization, type testApp } from '../helpers.ts';
import { enableAgents } from '../agents/fixtures.ts';

type Ctx = Awaited<ReturnType<typeof testApp>>;

/** The employee of the example cases. No answer to office, guest or agent, no mail, log line or URL may hold this name. */
export const EMPLOYEE = { first: 'Erna', last: 'Beispielfrau' };

/** Who can sign in. Emil stands in today, Sina is the SBV, Frieda a substitute nobody has invited, Fred left yesterday. */
const PEOPLE = {
  chair: ['Otto', 'A', 1, 'm', 'member'], deputy: ['Käthe', 'B', 1, 'f', 'member'], member: ['Lena', 'A', 2, 'f', 'member'], absent: ['Hanno', 'A', 3, 'm', 'member'],
  standIn: ['Emil', 'A', 5, 'm', 'substitute'], substitute: ['Frieda', 'A', 6, 'f', 'substitute'], guest: ['Sina', null, null, null, 'sbv'],
  office: ['Olga', null, null, null, 'office'], officeCases: ['Olaf', null, null, null, 'office'], former: ['Fred', 'A', 7, 'm', 'member'],
} as const;
export type Who = keyof typeof PEOPLE;
const PASSWORD = 'ein-sehr-langes-passwort';

/**
 * The council of design section 8 (seven seats, lists, North Rhine-Westphalia) with a meeting today: item 1 is a case, Emil
 * stands in for Hanno, Sina is invited as SBV. Days are relative to today, because the database reads the clock.
 */
export async function exampleCouncil(ctx: Ctx) {
  const { db, app } = ctx;
  const { cookie: owner, me } = await setupOrganization(app, { organizationName: 'Betriebsrat Beispielwerk', email: 'otto@example.org', password: PASSWORD });
  const organizationId = (await db.selectFrom('app_user').select('organization_id').where('id', '=', me.id).executeTakeFirstOrThrow()).organization_id;
  const org = { organization_id: organizationId };
  const today = await orgToday(db, organizationId);
  const passwordHash = await hashPassword(PASSWORD);
  const term = await db.updateTable('council_term').set({ seats: 7, election: 'lists', minority_gender: 'f', minority_min: 2 }).returning('id').executeTakeFirstOrThrow();

  const first = await db.selectFrom('mandate').select(['id', 'person_id']).executeTakeFirstOrThrow();
  await db.updateTable('mandate').set({ list_label: 'A', list_place: 1, gender: 'm' }).execute();
  const mandates = { chair: first.id } as Record<Who, string>, users = { chair: me.id } as Record<Who, string>, cookies = { chair: owner } as Record<Who, string>, people = { chair: first.person_id } as Record<Who, string>;
  for (const [who, [name, list, place, gender, kind]] of Object.entries(PEOPLE) as [Who, (typeof PEOPLE)[Who]][]) {
    if (who === 'chair') continue;
    const email = `${who.toLowerCase()}@example.org`;
    const user = await db.insertInto('app_user').values({ ...org, email, name: `${name} Muster`, password_hash: passwordHash }).returning('id').executeTakeFirstOrThrow();
    const person = await db.insertInto('person').values({ ...org, first_name: name, last_name: 'Muster' }).returning('id').executeTakeFirstOrThrow();
    await db.insertInto('person_account').values({ ...org, person_id: person.id, user_id: user.id }).execute();
    const m = await db.insertInto('mandate').values({
      ...org, term_id: term.id, person_id: person.id, kind, list_label: list, list_place: place, gender, starts_on: '2026-05-01', ends_on: who === 'former' ? addDays(today, -1) : null, end_reason: who === 'former' ? 'Amt niedergelegt' : null,
      allowed_on: kind === 'office' ? '2026-05-04' : null, cases_allowed_on: who === 'officeCases' ? '2026-05-04' : null,
    }).returning('id').executeTakeFirstOrThrow();
    [users[who], people[who], mandates[who]] = [user.id, person.id, m.id];
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: PASSWORD } });
    if (login.statusCode !== 200) throw new Error(login.body);
    cookies[who] = `ov_session=${login.cookies.find((c) => c.name === 'ov_session')!.value}`;
  }
  await db.insertInto('council_office').values({ ...org, mandate_id: mandates.deputy, office: 'deputy', starts_on: '2026-05-01' }).execute();
  await db.updateTable('session').set({ mfa_at: new Date() }).execute();

  const employee = await db.insertInto('person').values({ ...org, first_name: EMPLOYEE.first, last_name: EMPLOYEE.last }).returning('id').executeTakeFirstOrThrow();
  const year = Number(today.slice(0, 4));
  const addCase = async (no: number, received: string, values: object = {}) => (await db.insertInto('council_case').values({
    ...org, case_year: year, case_no: no, kind: 'hiring', person_id: employee.id, department: 'Lager', received_on: received, received_by: 'chair', documents: 'complete', note_encrypted: encrypt(`${EMPLOYEE.last} kennt das Lager`), ...values,
  }).returning('id').executeTakeFirstOrThrow()).id;
  const caseId = await addCase(1, addDays(today, -3));
  const otherCase = await addCase(2, addDays(today, -1));
  await sql`insert into number_sequence (organization_id, kind, year, next_value) values (${organizationId}, 'case', ${year}, 3) on conflict do nothing`.execute(db);

  const meetingId = (await db.insertInto('meeting').values({ ...org, term_id: term.id, held_on: today, starts_at: '13:00', place: 'BR-Büro' }).returning('id').executeTakeFirstOrThrow()).id;
  const item = async (position: number, title: string, case_id: string | null) => (await db.insertInto('agenda_item').values({ ...org, meeting_id: meetingId, position, title, goal: 'resolution', case_id, proposal_encrypted: encrypt(`Entwurf zu ${EMPLOYEE.last}`) }).returning('id').executeTakeFirstOrThrow()).id;
  const items = { hiring: await item(1, `Personelle Maßnahme ${year}/001`, caseId), other: await item(2, `Personelle Maßnahme ${year}/002`, otherCase), plain: await item(3, 'Pausenraum', null) };
  const participants = {} as Partial<Record<Who, string>>;
  const invite = async (who: Who, values: object) => { participants[who] = (await db.insertInto('participant').values({ ...org, meeting_id: meetingId, mandate_id: mandates[who], role: 'member', invited_at: new Date(), channel: 'email', ...values }).returning('id').executeTakeFirstOrThrow()).id; };
  for (const who of ['chair', 'deputy', 'member'] as const) await invite(who, {});
  await invite('absent', { reply: 'no', reply_reason: 'leave', replied_at: new Date() });
  await invite('standIn', { role: 'stand_in', stands_for: participants.absent, only_item_id: items.hiring, rule: 'next_on_list', rule_note: 'Liste A, Platz 5' });
  await invite('guest', { role: 'guest', guest_kind: 'sbv' });
  await db.updateTable('agenda_item').set({ announced_at: new Date() }).execute();
  await db.updateTable('meeting').set({ invited_at: new Date() }).execute();

  return {
    organizationId, today, year, termId: term.id, employeeId: employee.id, caseId, otherCase, meetingId, items, participants: participants as Record<Who, string>, mandates, users, people, cookies,
    as: (who: Who) => client(app, { cookie: cookies[who] }), addCase,
  };
}
export type ExampleCouncil = Awaited<ReturnType<typeof exampleCouncil>>;

/** Moves the meeting by some days, past the rule that an invited meeting keeps its day. */
export const moveMeeting = (ctx: Pick<Ctx, 'db'>, o: ExampleCouncil, days: number) => ctx.db.transaction().execute(async (tx) => {
  await sql`set local session_replication_role = replica`.execute(tx);
  await tx.updateTable('meeting').set({ held_on: addDays(o.today, days) }).where('id', '=', o.meetingId).execute();
});

/** An agent's personal token of the chair and an API key of the council; switches agents on for the moment it takes. */
export async function agentTokens(ctx: Ctx, o: ExampleCouncil) {
  await enableAgents(ctx);
  const chair = o.as('chair');
  const agent = await chair.post('/personal-tokens', { name: `Agent ${randomUUID()}`, access: 'write' });
  const key = await chair.post('/api-tokens', { name: `Schlüssel ${randomUUID()}`, roleId: (await ctx.db.selectFrom('role').select('id').where('builtin_key', '=', 'member').executeTakeFirstOrThrow()).id });
  if (!agent.body.token || !key.body.token) throw new Error(JSON.stringify([agent.body, key.body]));
  return { agent: agent.body.token as string, apiKey: key.body.token as string };
}
