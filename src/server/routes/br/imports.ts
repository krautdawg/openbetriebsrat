import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { type ImportLayout, idParam } from '../../../shared/br/common.ts';
import { importPatch, importPreview, importQuery, importRun } from '../../../shared/br/imports.ts';
import { requireActor } from '../../auth/session.ts';
import { commitRun, createRun, dropOldPreviews, findRun, patchRun, previewOf, runDto, undoRun } from '../../br/import/run.ts';
import { assertIfMatch, setETag, versionOf } from '../../http/concurrency.ts';
import { acceptRawBytes, bytesOf, uploadName } from '../../http/upload.ts';
import { type Actor, requirePermission } from '../../policy.ts';

const tags = ['council'];
/** A list of cases holds what the cases module holds, and old resolutions name employees too. */
const mayTouch = (actor: Actor, layout: ImportLayout, need: 'read' | 'write') => { if (layout === 'cases' || layout === 'resolutions') requirePermission(actor, 'cases', need); };

/** Taking over lists: preview first, one commit, one undo. */
export const importRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  acceptRawBytes(app);

  app.get('/imports', { config: { right: 'council:write' }, schema: { tags, summary: 'Übernahmen von Listen', response: { 200: z.array(importRun) } } }, async (req) => {
    const { organizationId } = requireActor(req);
    await dropOldPreviews(db, organizationId);
    return (await db.selectFrom('import_run').selectAll().where('organization_id', '=', organizationId).orderBy('created_at', 'desc').limit(100).execute()).map(runDto);
  });

  app.post('/imports', { config: { right: 'council:write' }, schema: { tags, summary: 'Liste hochladen (XLSX oder CSV) und als Vorschau zeigen', querystring: importQuery, response: { 201: importPreview } } }, async (req, reply) => {
    const actor = requireActor(req);
    mayTouch(actor, req.query.layout, 'write');
    const p = await createRun(db, actor, { ...req.query, bytes: bytesOf(req.body), fileName: uploadName(req, undefined) }, req.uiLang);
    setETag(reply, p.version);
    return reply.code(201).send(p);
  });

  app.get('/imports/:id', { config: { right: 'council:write' }, schema: { tags, summary: 'Vorschau einer Übernahme', params: idParam, response: { 200: importPreview } } }, async (req, reply) => {
    const actor = requireActor(req), r = await findRun(db, actor.organizationId, req.params.id);
    mayTouch(actor, r.layout, 'read');
    const p = await previewOf(db, r, req.uiLang);
    setETag(reply, p.version);
    return p;
  });

  app.patch('/imports/:id', { config: { right: 'council:write' }, schema: { tags, summary: 'Spalten zuordnen und Fragen beantworten (mit If-Match)', params: idParam, body: importPatch, response: { 200: importPreview } } }, async (req, reply) => {
    const p = await db.transaction().execute(async (tx) => {
      const actor = requireActor(req), r = await findRun(tx, actor.organizationId, req.params.id, true);
      mayTouch(actor, r.layout, 'write');
      assertIfMatch(req, versionOf(r.updated_at));
      return patchRun(tx, r, req.body, req.uiLang);
    });
    setETag(reply, p.version);
    return p;
  });

  app.post('/imports/:id/commit', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Vorschau übernehmen', params: idParam, response: { 200: importRun } } }, async (req) =>
    runDto(await db.transaction().execute(async (tx) => {
      const actor = requireActor(req);
      mayTouch(actor, (await findRun(tx, actor.organizationId, req.params.id)).layout, 'write');
      return commitRun(tx, actor, req.params.id, req.uiLang);
    })));

  app.post('/imports/:id/undo', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Übernahme rückgängig machen, solange nichts darauf aufbaut', params: idParam, response: { 200: importRun } } }, async (req) =>
    runDto(await db.transaction().execute(async (tx) => {
      const actor = requireActor(req);
      mayTouch(actor, (await findRun(tx, actor.organizationId, req.params.id)).layout, 'write');
      return undoRun(tx, actor, req.params.id);
    })));
};
