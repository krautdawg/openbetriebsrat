import { sql } from 'kysely';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../../../src/server/config.ts';
import { encrypt } from '../../../src/server/crypto.ts';
import type { Db } from '../../../src/server/db.ts';
import type { ExampleCouncil } from '../fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-cases-'));

/** Lets the database believe it is another day; `restore` puts its own clock back for the next file. */
export async function clock(db: Db) {
  const { rows: [r] } = await sql<{ def: string }>`select pg_get_functiondef('br_today'::regproc) as def`.execute(db);
  const set = (day: string) => sql.raw(`create or replace function br_today(org uuid) returns date language sql stable as $$ select date '${day}' from organization where id = org $$`).execute(db);
  return { set, restore: () => sql.raw(r!.def).execute(db) };
}

/** The meeting of the fixture is open with four voters on every item, so that rows of `resolution` can be written. */
export async function openMeeting(db: Db, o: ExampleCouncil) {
  await db.insertInto('minutes').values({ organization_id: o.organizationId, meeting_id: o.meetingId, begun_at: '13:00' }).execute();
  await db.updateTable('participant').set({ only_item_id: null }).where('id', '=', o.participants.standIn).execute();
  await db.updateTable('participant').set({ present: true, mode: 'room' }).where('id', 'in', [o.participants.chair, o.participants.deputy, o.participants.member, o.participants.standIn]).execute();
}
let no = 15;
export const vote = async (db: Db, o: ExampleCouncil, itemId: string, yes: number, against: number) => (await db.insertInto('resolution').values({
  organization_id: o.organizationId, meeting_id: o.meetingId, item_id: itemId, resolution_year: o.year, resolution_no: ++no, wording_encrypted: encrypt('Die Zustimmung wird verweigert.'), votes_yes: yes, votes_no: against, votes_abstained: 0,
}).returning('id').executeTakeFirstOrThrow()).id;
