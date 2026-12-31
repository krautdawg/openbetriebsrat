import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { reqSerializer } from '../../src/server/app.ts';
import { config } from '../../src/server/config.ts';
import { getBlob, putBlob } from '../../src/server/files/store.ts';
import { reset, testApp } from '../helpers.ts';
import { EMPLOYEE, exampleCouncil, type ExampleCouncil } from './fixtures.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'obr-files-'));
const ctx = await testApp();
const { db } = ctx;
afterAll(() => ctx.close());
let o: ExampleCouncil, fileId: string;
beforeAll(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
  const bytes = Buffer.from(`Anhörung zu ${EMPLOYEE.last}`);
  const sha256 = await putBlob(bytes);
  fileId = (await db.insertInto('file').values({ organization_id: o.organizationId, sha256, size_bytes: bytes.length, mime_type: 'application/pdf', name: 'anhoerung.pdf', purpose: 'record' }).returning('id').executeTakeFirstOrThrow()).id;
  await db.insertInto('attachment').values({ file_id: fileId, organization_id: o.organizationId, case_id: o.caseId, kind: 'request' }).execute();
});

it('keeps no plain text of a stored file on the disk', async () => {
  const names = (await readdir(config.filesDir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
  expect(names.length).toBeGreaterThan(0);
  for (const f of names) expect((await readFile(join(f.parentPath, f.name))).includes(EMPLOYEE.last)).toBe(false);
  const { sha256 } = await db.selectFrom('file').select('sha256').where('id', '=', fileId).executeTakeFirstOrThrow();
  expect((await getBlob(sha256)).toString()).toContain(EMPLOYEE.last);
});

it('never hands out a file of a case, a letter or the minutes through the documents, not even to the chair', async () => {
  const chair = o.as('chair');
  for (const url of [`/files/${fileId}/content`, `/files/${fileId}/versions`]) expect((await chair.get(url)).status, url).toBe(404);
  expect((await chair.patch(`/files/${fileId}`, { name: 'x' })).status).toBe(404);
  expect((await chair.del(`/files/${fileId}`)).status).toBe(404);
  expect(JSON.stringify((await chair.get('/files?q=anhoerung')).body)).not.toContain('anhoerung');
});

it('writes no search term into the request log', () => {
  expect(reqSerializer({ method: 'GET', url: `/api/v1/persons?q=${EMPLOYEE.last}`, host: 'x' })).toEqual({ method: 'GET', url: '/api/v1/persons', host: 'x' });
});
