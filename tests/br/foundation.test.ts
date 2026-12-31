import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFUSALS } from '../../src/server/br/refusals.ts';
import { reset, testApp } from '../helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());
const connectionString = process.env.TEST_DATABASE_URL ?? 'postgres://openapps:openapps@127.0.0.1:55440/openbetriebsrat_test';
const EXAMPLE = readFileSync('tests/br/worked-example.sql', 'utf8');

/** u(1) = '00000000-0000-0000-0000-000000000001' as SQL. */
const u = (n: number) => `'00000000-0000-0000-0000-${String(n).padStart(12, '0')}'::uuid`;
const O = u(1), T = u(2), G = u(20), LATER = u(21), ITEM = u(30), CASE = u(40);
const member = (n: number) => u(100 + n);
const vote = (no: number, values: Record<string, string | number> = {}) => {
  const v = { organization_id: O, meeting_id: G, item_id: ITEM, resolution_year: 2027, resolution_no: no, wording_encrypted: "'x'", votes_yes: 3, votes_no: 0, votes_abstained: 0, ...values };
  return `insert into resolution (${Object.keys(v).join(', ')}) values (${Object.values(v).join(', ')})`;
};
/** In the zone of br_today: between midnight here and in UTC, current_date would be a day behind. */
const SETUP = `
set local time zone 'Europe/Berlin';
insert into organization (id, name) values (${O}, 'Regeln');
select ov_seed_builtin_roles(${O});
insert into app_user (id, organization_id, email, name) values (${u(9)}, ${O}, 'regeln@example.org', 'Regeln');
insert into council_settings (organization_id, employer_name, establishment, land, over_twenty, hosting_shape) values (${O}, 'x', 'x', 'NW', true, 'council');
insert into council_term (id, organization_id, seats, election, starts_on, regular_end_on, active) values (${T}, ${O}, 3, 'lists', current_date - 100, current_date + 900, true);
insert into person (id, organization_id, last_name) select ('00000000-0000-0000-0000-000000000' || (100 + g))::uuid, ${O}, 'P' || g from generate_series(1, 6) g;
insert into mandate (id, organization_id, term_id, person_id, kind, list_label, list_place, starts_on)
  select ('00000000-0000-0000-0000-000000000' || (100 + g))::uuid, ${O}, ${T}, ('00000000-0000-0000-0000-000000000' || (100 + g))::uuid, case when g <= 3 then 'member' else 'substitute' end, 'A', g, current_date - 100 from generate_series(1, 5) g;
insert into council_office (organization_id, mandate_id, office, starts_on) values (${O}, ${member(1)}, 'chair', current_date - 100);
insert into absence (organization_id, mandate_id, starts_on, ends_on, reason) values (${O}, ${member(2)}, current_date, current_date + 5, 'leave');
insert into meeting (id, organization_id, term_id, held_on, starts_at, place) values (${G}, ${O}, ${T}, current_date, '10:00', 'x'), (${LATER}, ${O}, ${T}, current_date + 10, '10:00', 'x');
insert into agenda_item (id, organization_id, meeting_id, position, title, goal, announced_at) values (${ITEM}, ${O}, ${G}, 1, 'eins', 'resolution', now()), (${u(31)}, ${O}, ${G}, 2, 'zwei', 'resolution', now());
insert into participant (id, organization_id, meeting_id, role, mandate_id, present, mode) select ('00000000-0000-0000-0000-000000000' || (200 + g))::uuid, ${O}, ${G}, 'member', ('00000000-0000-0000-0000-000000000' || (100 + g))::uuid, true, case when g = 3 then 'remote' else 'room' end from generate_series(1, 3) g;
insert into minutes (meeting_id, organization_id, print_hash) values (${G}, ${O}, repeat('a', 64));
insert into council_case (id, organization_id, case_year, case_no, kind, received_on, received_by, documents) values (${CASE}, ${O}, 2027, 1, 'hiring', current_date, 'chair', 'complete');
insert into file (id, organization_id, sha256, size_bytes, mime_type, name, purpose) values (${u(50)}, ${O}, repeat('b', 64), 1, 'text/plain', 'x', 'record');`;

const mandate = (kind: string, more = '', values = '') => `insert into mandate (organization_id, term_id, person_id, kind, starts_on${more}) values (${O}, ${T}, ${member(6)}, '${kind}', current_date${values})`;
const guest = (cols: string, vals: string) => `insert into participant (organization_id, meeting_id, role, ${cols}) values (${O}, ${G}, 'guest', ${vals})`;
/** What the worked example does not provoke; the last statement of each is the refused one. */
const PROVOKED: Record<string, string[]> = {
  mandate_once: [`insert into mandate (organization_id, term_id, person_id, kind, starts_on) values (${O}, ${T}, ${member(4)}, 'substitute', current_date)`],
  mandate_dates: [`update mandate set ends_on = starts_on - 1 where id = ${member(4)}`],
  mandate_office: [mandate('office')],
  office_one_per_person: [`insert into council_office (organization_id, mandate_id, office, starts_on) values (${O}, ${member(1)}, 'deputy', current_date)`],
  office_dates: [`update council_office set ends_on = starts_on - 1`],
  absence_overlap: [`insert into absence (organization_id, mandate_id, starts_on, ends_on, reason) values (${O}, ${member(2)}, current_date + 5, current_date + 6, 'other')`],
  absence_dates: [`update absence set ends_on = starts_on - 1`],
  term_dates: [`update council_term set regular_end_on = starts_on`],
  term_minority: [`update council_term set minority_gender = 'f'`],
  term_reduced: [`update council_term set reduced_to = 3, reduced_reason = 'niemand rückt nach'`],
  agents_complete: ['update council_settings set agents_enabled_at = now()'],
  case_due: [`update council_case set due_on = current_date, due_set_by = 'Personalabteilung' where id = ${CASE}`],
  reply_reasons: [`insert into agenda_item (id, organization_id, meeting_id, position, title, goal, case_id, announced_at) values (${u(32)}, ${O}, ${G}, 3, 'drei', 'resolution', ${CASE}, now())`, vote(1, { item_id: u(32) }), `insert into case_reply (organization_id, case_id, kind, resolution_id, grounds, written_on) select ${O}, ${CASE}, 'refuse', id, '{1}', current_date from resolution`],
  reply_voided: [`insert into case_reply (organization_id, case_id, kind, written_on, voided_at) values (${O}, ${CASE}, 'ask_documents', current_date, now())`],
  meeting_over: [`update meeting set cancelled_at = now(), cancel_reason = 'krank' where id = ${G}`],
  meeting_cancelled: [`update meeting set cancelled_at = now() where id = ${LATER}`],
  meeting_remote: [`update meeting set remote_allowed = true where id = ${LATER}`],
  meeting_draft: [`update meeting set via_agent = true, invited_at = now() where id = ${LATER}`],
  agenda_draft: [`insert into agenda_item (organization_id, meeting_id, position, title, goal, via_agent, announced_at) values (${O}, ${LATER}, 1, 'xx', 'discussion', true, now())`],
  agenda_admitted: [`insert into agenda_item (organization_id, meeting_id, position, title, goal, admit_yes) values (${O}, ${LATER}, 1, 'xx', 'discussion', 1)`],
  agenda_jav: [`insert into agenda_item (organization_id, meeting_id, position, title, goal, jav_votes, majority) values (${O}, ${LATER}, 1, 'xx', 'resolution', true, 'all_members')`],
  agenda_position: ['set constraints all immediate', `insert into agenda_item (organization_id, meeting_id, position, title, goal) values (${O}, ${LATER}, 1, 'xx', 'discussion'), (${O}, ${LATER}, 1, 'yy', 'discussion')`],
  participant_once: [`insert into participant (organization_id, meeting_id, role, mandate_id) values (${O}, ${G}, 'member', ${member(1)})`],
  participant_who: [guest('guest_name', "'Frau Beispiel'")],
  participant_reply: [`update participant set reply = 'no', replied_at = now() where mandate_id = ${member(1)}`],
  participant_present: [`update participant set mode = null where mandate_id = ${member(1)}`],
  participant_confirmed: [`update participant set confirmation = 'Ich war dabei.', confirmed_at = now() where mandate_id = ${member(1)}`],
  confirmation_fixed: [`update participant set confirmation = 'Ich war dabei.', confirmed_at = now() where mandate_id = ${member(3)}`, `update participant set confirmation = 'Ich war doch nicht dabei.' where mandate_id = ${member(3)}`],
  item_dropped: [`update agenda_item set dropped_at = now() where id = ${ITEM}`, vote(1)],
  jav_no_vote: [vote(1, { jav_present: 1 })],
  jav_not_listed: [`insert into agenda_item (id, organization_id, meeting_id, position, title, goal, jav_votes, announced_at) values (${u(33)}, ${O}, ${G}, 3, 'drei', 'resolution', true, now())`, vote(1, { item_id: u(33), jav_present: 1 })],
  voter_affected: [`update council_case set affected_mandate_id = ${member(3)} where id = ${CASE}`, `insert into agenda_item (id, organization_id, meeting_id, position, title, goal, case_id, announced_at) values (${u(33)}, ${O}, ${G}, 3, 'drei', 'resolution', ${CASE}, now())`, vote(1, { item_id: u(33) })],
  // The person of the case: no note opens the vote, and nobody becomes that person after they have voted.
  voter_own_case: [`update council_case set person_id = ${member(3)} where id = ${CASE}`, `insert into agenda_item (id, organization_id, meeting_id, position, title, goal, case_id, announced_at, affected_note_encrypted) values (${u(33)}, ${O}, ${G}, 3, 'drei', 'resolution', ${CASE}, now(), 'Grund')`, vote(1, { item_id: u(33) })],
  confirms_nothing: [vote(1), vote(2, { confirms_id: "(select id from resolution)" })],
  no_quorum: [vote(1, { votes_yes: 1 })],
  // Two people for one member: the stand-in is there for one who is not on the list as present and the member comes back in another row.
  too_many_voters: ["update council_term set starts_on = starts_on; alter table council_term disable trigger user; update council_term set seats = 3", `insert into participant (organization_id, meeting_id, role, mandate_id, stands_for, rule, rule_note, present, mode) values (${O}, ${G}, 'stand_in', ${member(4)}, ${u(201)}, 'by_hand', 'Prüfung', true, 'room')`, `update participant set present = false, mode = null where id = ${u(201)}`, `alter table participant disable trigger user; insert into participant (organization_id, meeting_id, role, mandate_id, present, mode) values (${O}, ${G}, 'member', ${member(5)}, true, 'room')`, vote(1)],
  resolution_confirms_once: [vote(1), "update resolution set suspended_by = 'sbv', suspended_on = current_date", vote(2, { confirms_id: '(select id from resolution where resolution_no = 1)' }), vote(3, { confirms_id: '(select id from resolution where resolution_no = 1)' })],
  resolution_jav: [vote(1, { jav_yes: 1 })],
  minutes_day: [`update minutes set signed_on = current_date + 1, signer_chair = ${member(1)}, signer_second = ${member(2)}, original_place = 'Ordner'`],
  minutes_times: ["update minutes set ended_at = '12:00'"],
  attachment_guests: [`insert into attachment (file_id, organization_id, case_id, kind, for_guests) values (${u(50)}, ${O}, ${CASE}, 'request', true)`],
};

describe('the rules in the database', () => {
  it('runs the worked example', async () => {
    const c = new pg.Client({ connectionString });
    await c.connect();
    try {
      const results = (await c.query(EXAMPLE)) as unknown as pg.QueryResult[];
      const last = results.filter((r) => r.rows.length).at(-1)!;
      expect(Object.values(last.rows[0] as object)[0]).toMatch(/^96 checks passed/);
    } finally { await c.query('rollback'); await c.end(); }
  });

  it.each(Object.keys(PROVOKED))('refuses %s', async (name) => {
    const c = new pg.Client({ connectionString });
    await c.connect();
    try {
      await c.query('begin');
      await c.query(SETUP);
      const steps = PROVOKED[name]!;
      for (const s of steps.slice(0, -1)) await c.query(s);
      await expect(c.query(steps.at(-1)!)).rejects.toMatchObject({ constraint: name });
    } finally { await c.query('rollback'); await c.end(); }
  });

  it('leaves no refusal without a test and no rule without a refusal', () => {
    const inExample = [...EXAMPLE.matchAll(/pg_temp\.refused\('(?:[^']|'')*',\s*'([a-z_0-9]+)'/g)].map((m) => m[1]!);
    const tested = new Set([...inExample, ...Object.keys(PROVOKED)]);
    expect(Object.keys(REFUSALS).filter((k) => !tested.has(k))).toEqual(['resolution_rests']); // refused by the route of the letter: tests/br/cases
    const sources = ['1000_br_council', '1001_br_meetings', '1002_br_records', '1003_br_review', '1004_br_legal_review'].map((f) => readFileSync(`migrations/${f}.sql`, 'utf8')).join('\n');
    const rules = [...sources.matchAll(/br_refuse\('(\w+)'\)|constraint (\w+) (?:check|exclude|unique)|create unique index (\w+)/g)].map((m) => m[1] ?? m[2] ?? m[3]!);
    // Guards against programming errors: they end as 500 or as the general conflict.
    const guards = ['resolution_stays', 'import_state', 'attachment_owner', 'case_no_key', 'resolution_no_key', 'person_org_key', 'app_user_org_key', 'file_org_key', 'mail_template_key_check', 'file_purpose_check', 'agenda_late', 'erasure_log_what', 'council_case_kind_check'];
    expect([...new Set(rules)].filter((r) => !(r in REFUSALS) && !guards.includes(r))).toEqual([]);
  });
});

describe('races', () => {
  beforeAll(async () => {
    await reset(ctx.db);
    await sql.raw(SETUP.replace(`from generate_series(1, 5) g;`, `from generate_series(1, 2) g;`).replace('from generate_series(1, 3) g;', 'from generate_series(1, 2) g;')).execute(ctx.db);
  });
  /** Runs the statements at the same time, each held open for a moment on its own connection; returns the refused rules. */
  const together = async (...statements: string[]) => {
    const results = await Promise.all(statements.map(async (s) => {
      const c = new pg.Client({ connectionString });
      await c.connect();
      try { await c.query("begin; set local time zone 'Europe/Berlin'"); await c.query(s); await c.query('select pg_sleep(0.3)'); await c.query('commit'); return 'ok'; }
      catch (e) { await c.query('rollback'); return (e as { constraint?: string }).constraint ?? String(e); }
      finally { await c.end(); }
    }));
    return results.sort();
  };

  it('gives the last seat to one of two people', async () => {
    const seat = (n: number) => `insert into mandate (organization_id, term_id, person_id, kind, starts_on) values (${O}, ${T}, ${member(n)}, 'member', current_date)`;
    expect(await together(seat(3), seat(4))).toEqual(['mandate_seats', 'ok']);
  });

  it('never signs minutes that miss a vote', async () => {
    const sign = `select pg_sleep(0.1); update minutes set signed_on = current_date, signer_chair = ${member(1)}, signer_second = ${member(2)}, original_place = 'Ordner'`;
    expect(await together(vote(1, { votes_yes: 2 }), sign)).toEqual(['ok', 'ok']); // the signature waits for the vote
    expect(await together(vote(2, { votes_yes: 2 }))).toEqual(['record_signed']);
  });

  it('gives every case its own number', async () => {
    const q = () => sql<{ n: number }>`select br_next_number(${sql.raw(O)}, 'case', 2027) as n`.execute(ctx.db).then((r) => r.rows[0]!.n);
    expect((await Promise.all([q(), q(), q()])).sort()).toEqual([1, 2, 3]);
  });
});
