import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { sql } from 'kysely';
import type { ImportLayout } from '../../../src/shared/br/common.ts';
import type { ImportPreview } from '../../../src/shared/br/imports.ts';
import type { testApp } from '../../helpers.ts';

type Ctx = Awaited<ReturnType<typeof testApp>>;
export const sample = (name: string) => readFileSync(new URL(`../samples/${name}`, import.meta.url));

/** The council's day in this test database; the server reads it from br_today everywhere. Returns the way back. */
export async function clock(ctx: Pick<Ctx, 'db'>) {
  const original = (await sql<{ f: string }>`select pg_get_functiondef('br_today(uuid)'::regprocedure) as f`.execute(ctx.db)).rows[0]!.f;
  return {
    set: (day: string) => sql.raw(`create or replace function br_today(org uuid) returns date language sql stable as $$ select date '${day}' $$`).execute(ctx.db),
    reset: () => sql.raw(original).execute(ctx.db),
  };
}

export async function upload(ctx: Ctx, cookie: string, layout: ImportLayout, bytes: Buffer, fileName = 'liste.csv', query = '') {
  const res = await ctx.app.inject({ method: 'POST', url: `/api/v1/imports?layout=${layout}${query}`, headers: { cookie, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(fileName), 'idempotency-key': randomUUID() }, payload: bytes });
  return { status: res.statusCode, body: res.json() as ImportPreview & { type?: string; detail?: string } };
}
