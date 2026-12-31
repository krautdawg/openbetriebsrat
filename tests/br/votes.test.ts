import { sql } from 'kysely';
import { afterAll, expect, it } from 'vitest';
import { MAJORITIES } from '../../src/shared/br/common.ts';
import { resultOf } from '../../src/shared/br/votes.ts';
import { testApp } from '../helpers.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

/**
 * Every combination through the trigger and through the function on the screen. The trigger reads the number of voters from a
 * view; the test puts a view of its own in its place, inside one transaction that is rolled back.
 */
it('counts like the database, in every combination up to nine seats', async () => {
  const seats = [[3, null], [5, null], [7, null], [9, null], [9, 6], [7, 4]] as const;
  const seen = new Set<string>();
  await ctx.db.transaction().execute(async (tx) => {
    await sql.raw(`
      insert into organization (id, name) values ('00000000-0000-0000-0000-000000000001', 'Stimmen');
      create temp table voters (n integer) on commit drop; insert into voters values (0);
      create or replace view item_voter as select '00000000-0000-0000-0000-000000000003'::uuid as item_id, null::uuid as organization_id, null::uuid as participant_id, null::uuid as mandate_id, null::text as mode from generate_series(1, (select n from voters));
      insert into council_term (id, organization_id, seats, election, starts_on, regular_end_on) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 3, 'persons', current_date - 9, current_date + 9);
      insert into meeting (id, organization_id, term_id, held_on, starts_at, place) values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', current_date, '10:00', 'x');
      insert into agenda_item (id, organization_id, meeting_id, position, title, goal, announced_at) values ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 1, 'xx', 'resolution', now());
      insert into participant (organization_id, meeting_id, role, guest_kind, guest_name, present, mode) select '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'guest', 'jav', 'JAV ' || g, true, 'room' from generate_series(1, 3) g;
      insert into minutes (meeting_id, organization_id) values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001');
      create function pg_temp.vote(y integer, n integer, a integer, jp integer, jy integer) returns text language plpgsql as $$
      declare c text; ok boolean;
      begin
        begin
          insert into resolution (organization_id, meeting_id, item_id, resolution_year, resolution_no, wording_encrypted, votes_yes, votes_no, votes_abstained, jav_present, jav_yes)
          values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000003', 2027, 1, 'x', y, n, a, jp, jy) returning adopted into ok;
          raise exception 'undo' using errcode = 'P0001';
        exception when check_violation then get stacked diagnostics c = constraint_name; return c;
          when raise_exception then return case when ok then 'adopted' else 'rejected' end;
        end;
      end $$;`).execute(tx);
    for (const [n, reduced] of seats) for (const majority of MAJORITIES) {
      const jav = majority === 'simple' && n === 7;
      await sql`update council_term set seats = ${n}, reduced_to = ${reduced}, reduced_reason = ${reduced && 'niemand rückt nach'}`.execute(tx);
      // An announced item is frozen, so each kind of majority gets a new one in its place.
      await sql`set local session_replication_role = replica`.execute(tx);
      await sql`update agenda_item set majority = ${majority}, jav_votes = ${jav}`.execute(tx);
      await sql`set local session_replication_role = origin`.execute(tx);
      for (let present = 0; present <= n; present++) {
        await sql`update voters set n = ${present}`.execute(tx);
        const { rows } = await sql<{ y: number; n: number; a: number; jp: number; jy: number; got: string }>`
          select y, n, a, jp, jy, pg_temp.vote(y, n, a, jp, jy) as got from generate_series(0, ${sql.lit(present + 1)}) y, generate_series(0, ${sql.lit(present + 1)}) n, generate_series(0, ${sql.lit(present + 1)}) a, generate_series(0, ${sql.lit(jav ? 3 : 0)}) jp, generate_series(0, ${sql.lit(jav ? 3 : 0)}) jy
          where y + n + a <= ${sql.lit(present + 1)} and jy <= jp`.execute(tx);
        for (const r of rows) {
          const { outcome } = resultOf({ base: reduced ?? n, present, majority, yes: r.y, no: r.n, abstained: r.a, jav: { present: r.jp, yes: r.jy } });
          if (outcome !== r.got) expect.fail(JSON.stringify({ seats: n, reduced, majority, present, ...r, outcome }));
          seen.add(outcome);
        }
      }
    }
    throw new Error('undo');
  }).catch((e: Error) => { if (e.message !== 'undo') throw e; });
  expect([...seen].sort()).toEqual(['adopted', 'no_quorum', 'rejected', 'votes_exceed_present']);
}, 120_000);

it('matches line 2 of the worked example', () => {
  const seven = (present: number, yes: number, no: number, abstained: number, more: object = {}) => resultOf({ base: 7, present, majority: 'simple', yes, no, abstained, ...more }).outcome;
  expect([seven(7, 4, 3, 0), seven(7, 3, 3, 1), seven(7, 3, 0, 4)]).toEqual(['adopted', 'rejected', 'rejected']);
  expect([seven(4, 3, 1, 0), seven(4, 2, 1, 1), seven(4, 2, 1, 0)]).toEqual(['adopted', 'rejected', 'no_quorum']);
  expect([seven(5, 3, 1, 0), seven(6, 3, 1, 0)]).toEqual(['adopted', 'rejected']);
  expect([4, 3].map((yes) => seven(7, yes, 7 - yes, 0, { majority: 'all_members' }))).toEqual(['adopted', 'rejected']);
  expect([6, 5].map((yes) => seven(7, yes, 7 - yes, 0, { majority: 'three_quarters' }))).toEqual(['adopted', 'rejected']);
  expect([3, 1].map((yes) => seven(7, 3, 3, 1, { jav: { present: 3, yes } }))).toEqual(['adopted', 'rejected']);
  expect(resultOf({ base: 7, present: 5, majority: 'simple', yes: 2, no: 1, abstained: 2 })).toEqual({ outcome: 'rejected', took: 5, needed: 3 });
});
