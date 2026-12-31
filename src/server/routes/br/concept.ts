import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { registerText } from '../../../shared/br/retention.ts';
import { requireActor } from '../../auth/session.ts';
import type { Db } from '../../db.ts';
import { sendFile } from '../../http/upload.ts';
import { type ConceptSettings, registerTextOf, renderConcept } from '../../pdf/br/concept.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['council'];
/** The gate lets nobody in before the set-up, so the row is there. */
const settingsOf = async (db: Db, organizationId: string): Promise<ConceptSettings> => {
  const s = await db.selectFrom('council_settings').selectAll().where('organization_id', '=', organizationId).executeTakeFirstOrThrow();
  return { employerName: s.employer_name, establishment: s.establishment, hostingShape: s.hosting_shape, factorForCases: s.factor_for_cases, agentsResolutionOn: s.agents_enabled_at && s.agents_resolution_on };
};

/** Data protection papers from the settings of the council, in German. */
export const conceptRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  app.get('/council/concept.pdf', { config: { right: 'council:read' }, schema: { tags, summary: 'Datenschutzkonzept des Betriebsrats (PDF)' } }, async (req, reply) => {
    const { organizationId } = requireActor(req);
    const o = await db.selectFrom('organization').selectAll().where('id', '=', organizationId).executeTakeFirstOrThrow();
    const pdf = await renderConcept({
      council: { name: o.name, street: o.street, postalCode: o.postal_code, city: o.city, email: o.email }, settings: await settingsOf(db, organizationId), today: await orgToday(db, organizationId), demo: o.is_demo,
    });
    return sendFile(reply, { name: 'Datenschutzkonzept.pdf', mime_type: 'application/pdf' }, pdf, true);
  });
  app.get('/council/register-text', { config: { right: 'council:read' }, schema: { tags, summary: 'Text für das Verzeichnis der Verarbeitungstätigkeiten des Arbeitgebers', response: { 200: registerText } } }, async (req) =>
    ({ text: registerTextOf(await settingsOf(db, requireActor(req).organizationId)) }));
};
