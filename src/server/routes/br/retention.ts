import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { idParam } from '../../../shared/br/common.ts';
import { reasonBody } from '../../../shared/br/cases.ts';
import { erased, eraseInput, retentionPage, retentionProposal } from '../../../shared/br/retention.ts';
import { requireActor } from '../../auth/session.ts';
import { eraseDue, heldCases, keepCase, retentionProposals } from '../../br/retention.ts';
import { recordCaseErasureFile, recordErasureFile } from '../../gdpr/service.ts';
import { requirePermission } from '../../policy.ts';

const tags = ['cases'];

/** Proposals to erase closed cases (br/retention.ts). Nothing goes without a click. */
export const retentionRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  app.get('/retention', { config: { right: 'cases:read' }, schema: { tags, summary: 'Abgeschlossene Fälle, die zum Löschen anstehen, mit Grund und Tag', response: { 200: retentionPage } } }, async (req) => {
    const { organizationId } = requireActor(req);
    return { proposals: await retentionProposals(db, organizationId), held: await heldCases(db, organizationId) };
  });

  app.post('/cases/:id/keep', { config: { right: 'cases:write' }, schema: { tags, summary: 'Fall mit Grund behalten; nach sechs Monaten kommt der Vorschlag wieder', params: idParam, body: reasonBody, response: { 200: retentionProposal } } }, async (req) =>
    db.transaction().execute((tx) => keepCase(tx, requireActor(req), req.params.id, req.body.reason)));

  app.post('/cases/:id/erase', { config: { right: 'council:write', stepUp: true }, schema: { tags, summary: 'Person, Texte und Dateien eines Falls löschen; Nummer, Art und Tage bleiben', params: idParam, body: eraseInput, response: { 200: erased } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'cases', 'write');
    const { answer, anonymised } = await db.transaction().execute((tx) => eraseDue(tx, actor, req.params.id, req.body?.only));
    await recordCaseErasureFile(actor.organizationId, req.params.id, !!req.body?.only).catch((err) => req.log.error({ err }, 'erasure file append failed'));
    if (anonymised) await recordErasureFile(actor.organizationId, anonymised).catch((err) => req.log.error({ err }, 'erasure file append failed'));
    return answer;
  });
};
