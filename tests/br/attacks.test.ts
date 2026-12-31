import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '../../src/shared/dates.ts';
import { config } from '../../src/server/config.ts';
import { encrypt } from '../../src/server/crypto.ts';
import { IDEMPOTENT_ROUTES } from '../../src/server/http/idempotency.ts';
import { AGENT_OPERATIONS } from '../../src/server/policy.ts';
import { enableAgents } from '../agents/fixtures.ts';
import { names } from '../agents/helpers.ts';
import { reset, testApp } from '../helpers.ts';
import { agentTokens, EMPLOYEE, exampleCouncil, type ExampleCouncil, moveMeeting, type Who } from './fixtures.ts';

/**
 * Attack suite: every route of the council with a valid request, as another organisation, as each role, as a stand-in and a
 * guest before, on and after the day, as a former member, without a fresh confirmation, and as an agent with the switch off
 * and on. RIGHTS is the table of design.md section 2: the right, then who gets past without it and the marks (S = fresh
 * confirmation, A = open to agents, I = idempotency key). A new route needs a line there and, if it takes a body, one in BODIES.
 */
config.rateLimitPerMinute = 1_000_000;
config.filesDir = await mkdtemp(join(tmpdir(), 'obr-attack-'));
const ctx = await testApp();
const { db, app } = ctx;
afterAll(() => ctx.close());

const RIGHTS: Record<string, string> = {
  getCouncilMe: 'account', getCouncilSettings: 'council:read', postCouncilSetup: 'council:write', patchCouncilSettings: 'council:write', putCouncilFactor: 'council:write S', putCouncilAgents: 'council:write S',
  getDeadlineCalculation: 'council:read A', getStatuteReferences: 'council:read A',
  getCases: 'cases:read', postCasesSearch: 'cases:read', postCases: 'cases:write I', getCasesId: 'cases:read', patchCasesId: 'cases:write', postCasesIdAgenda: 'cases:write I', postCasesIdClose: 'cases:write', postCasesIdReopen: 'council:write',
  postCasesIdFiles: 'cases:write', getCasesIdFilesFileId: 'cases:read', deleteCasesIdFilesFileId: 'cases:write',
  postCasesIdReplies: 'cases:write I', patchRepliesId: 'cases:write', getRepliesIdLetterPdf: 'cases:read', putRepliesIdDelivery: 'cases:write', postRepliesIdFiles: 'cases:write', getRepliesIdFilesFileId: 'cases:read', postRepliesIdVoid: 'cases:write',
  getCouncil: 'council:read', postCouncilTerms: 'council:write I', patchCouncilTermsId: 'council:write', postCouncilTermsIdActivate: 'council:write S', postMandates: 'council:write I', patchMandatesId: 'council:write',
  postMandatesIdEnd: 'council:write S', postMandatesIdMoveUp: 'council:write S', postCouncilOffices: 'council:write S', postMandatesIdAccount: 'council:write S',
  getAbsences: 'council:read', postAbsences: 'council:write mandate', deleteAbsencesId: 'council:write mandate',
  getMeetings: 'meetings:read meeting A', postMeetings: 'meetings:write AI', getMeetingsId: 'meetings:read meeting A', patchMeetingsId: 'meetings:write', deleteMeetingsId: 'meetings:write', postMeetingsIdAdopt: 'meetings:write', postAgendaItemsIdAdopt: 'meetings:write',
  postMeetingsIdItems: 'meetings:write AI', patchAgendaItemsId: 'meetings:write', deleteAgendaItemsId: 'meetings:write', putMeetingsIdOrder: 'meetings:write', getAgendaItemsId: 'meetings:read meeting', postAgendaItemsIdFiles: 'meetings:write', getAgendaItemsIdFilesFileId: 'meetings:read meeting',
  postMeetingsIdGuests: 'meetings:write', deleteParticipantsId: 'meetings:write', getMeetingsIdChecks: 'meetings:read', postMeetingsIdInvitation: 'council:write I', getMeetingsIdInvitationPdf: 'meetings:read', putMeetingsIdReply: 'meetings:read meeting', putParticipantsIdReply: 'council:write',
  getParticipantsIdStandIn: 'meetings:read', postParticipantsIdStandIn: 'council:write', postMeetingsIdCancel: 'council:write I',
  postMeetingsIdSession: 'meetings:write', putMeetingsIdAttendance: 'meetings:write', putAgendaItemsIdAbsences: 'meetings:write', putAgendaItemsIdAdmission: 'meetings:write', putAgendaItemsIdResult: 'meetings:write', postAgendaItemsIdResolutions: 'meetings:write I', patchResolutionsId: 'meetings:write', putResolutionsIdSuspension: 'council:write', getResolutions: 'meetings:read',
  getMeetingsIdMinutes: 'meetings:read', patchMeetingsIdMinutes: 'meetings:write', putMeetingsIdConfirmation: 'meetings:read meeting', postMeetingsIdMinutesPrint: 'meetings:write', getMeetingsIdMinutesExcerptPdf: 'meetings:write', putMeetingsIdMinutesSignature: 'council:write',
  postMeetingsIdMinutesFiles: 'meetings:write', getMeetingsIdMinutesFilesFileId: 'meetings:read', postMeetingsIdMinutesNotes: 'meetings:write',
  getImports: 'council:write', postImports: 'council:write', getImportsId: 'council:write', patchImportsId: 'council:write', postImportsIdCommit: 'council:write S', postImportsIdUndo: 'council:write S',
  getRetention: 'cases:read', postCasesIdKeep: 'cases:write', postCasesIdErase: 'council:write S', getCouncilConceptPdf: 'council:read', getCouncilRegisterText: 'council:read',
};
const right = (op: string) => {
  const [need, ...rest] = RIGHTS[op]!.split(' ');
  const [module, level] = need!.split(':');
  return { module: module!, level: level ?? 'read', own: need === 'account' ? 'account' : rest.find((r) => r === 'mandate' || r === 'meeting'), marks: rest.at(-1) ?? '' };
};

const ID = '00000000-0000-4000-8000-000000000001';
const DAY = '2027-01-11';
/** A valid body per operation; operations without a line get `{}`. Uploads get bytes. */
let bodies: Record<string, unknown>;
const bodiesOf = (o: ExampleCouncil): Record<string, unknown> => ({
  postCouncilSetup: { employerName: 'x', establishment: 'x', land: 'NW', overTwenty: true, hostingShape: 'council', office: 'chair', term: { seats: 3, election: 'persons', minorityGender: null, minorityMin: null, startsOn: '2026-05-01', regularEndOn: '2030-05-31' } },
  patchCouncilSettings: { employerName: 'Beispielwerk GmbH' }, putCouncilFactor: { required: false }, putCouncilAgents: { enabled: false },
  postCasesSearch: { name: EMPLOYEE.last }, postCases: { kind: 'transfer' }, patchCasesId: { department: 'Versand' }, postCasesIdAgenda: { meetingId: o.meetingId }, postCasesIdClose: { as: 'withdrawn', reason: 'Angriff' }, postCasesIdReopen: { reason: 'Angriff' },
  postCasesIdReplies: { kind: 'ask_documents' }, patchRepliesId: { reasons: 'Angriff' }, putRepliesIdDelivery: { deliveredOn: o.today, deliveredTo: 'Angriff', proof: 'witness' }, postRepliesIdVoid: { reason: 'Angriff' },
  postCouncilTerms: { seats: 7, election: 'persons', minorityGender: null, minorityMin: null, startsOn: '2030-06-01', regularEndOn: '2034-05-31' }, patchCouncilTermsId: { seats: 9 }, postCouncilTermsIdActivate: { from: DAY },
  postMandates: { termId: o.termId, person: { lastName: 'Angriff' }, kind: 'substitute', startsOn: DAY }, patchMandatesId: { votes: 1 }, postMandatesIdEnd: { lastDay: DAY, reason: 'Angriff' }, postMandatesIdMoveUp: { from: DAY, reason: 'Angriff' },
  postCouncilOffices: { mandateId: o.mandates.member, office: 'deputy', startsOn: DAY }, postMandatesIdAccount: { email: 'angriff@example.org' }, postAbsences: { startsOn: DAY, endsOn: DAY, reason: 'leave' },
  postMeetings: { heldOn: DAY, startsAt: '10:00', place: 'Angriff' }, patchMeetingsId: { employerToldOn: o.today }, postMeetingsIdItems: { title: 'Angriff', goal: 'information' }, patchAgendaItemsId: { proposal: 'Angriff' }, putMeetingsIdOrder: { itemIds: Object.values(o.items) },
  postMeetingsIdGuests: { name: 'Angriff', kind: 'expert' }, putMeetingsIdReply: { reply: 'yes' }, putParticipantsIdReply: { reply: 'yes' }, postParticipantsIdStandIn: { mandateId: o.mandates.substitute }, postMeetingsIdCancel: { reason: 'Angriff' },
  putMeetingsIdAttendance: [{ participantId: o.participants.member, present: true, mode: 'room' }], putAgendaItemsIdAbsences: { absences: [] }, putAgendaItemsIdAdmission: { yes: 5, present: 5 }, putAgendaItemsIdResult: { text: 'Angriff' },
  postAgendaItemsIdResolutions: { wording: 'Angriff', yes: 3, no: 0, abstained: 0 }, patchResolutionsId: { wording: 'Angriff' }, putResolutionsIdSuspension: { by: 'sbv', on: o.today }, patchMeetingsIdMinutes: { general: 'Angriff' },
  putMeetingsIdConfirmation: { text: 'Ich habe teilgenommen.' }, putMeetingsIdMinutesSignature: { signedOn: o.today, chairId: o.mandates.chair, secondId: o.mandates.member, originalPlace: 'Ordner' }, postMeetingsIdMinutesNotes: { kind: 'objection', raisedBy: 'Angriff', raisedOn: o.today, text: 'Angriff' },
  patchImportsId: { decisions: {} }, postCasesIdKeep: { reason: 'Angriff' },
});
const query = (): Record<string, string> => ({ getDeadlineCalculation: `?kind=hiring&receivedOn=${DAY}&receivedBy=chair&documents=complete`, getMeetingsIdMinutesExcerptPdf: `?itemIds=${o.items.plain}`, postImports: '?layout=cases' });

interface Route { op: string; method: string; path: string; raw: boolean }
interface Answer { status: number; type: string; body: string }
let o: ExampleCouncil, routes: Route[], ids: Record<string, string>, tokens: { agent: string; apiKey: string };

beforeAll(async () => {
  await reset(db);
  o = await exampleCouncil(ctx);
  bodies = bodiesOf(o);
  const org = { organization_id: o.organizationId };
  const one = async (q: { executeTakeFirstOrThrow: () => Promise<{ id: string }> }) => (await q.executeTakeFirstOrThrow()).id;
  // A session that is open: what the routes of the minutes and the resolutions need. The case has an answer that waits for its delivery.
  await db.insertInto('minutes').values({ ...org, meeting_id: o.meetingId, begun_at: '13:00', general_encrypted: encrypt('Gäste begrüßt') }).execute();
  await db.updateTable('participant').set({ present: true, mode: 'room' }).where('id', 'in', [o.participants.chair, o.participants.deputy, o.participants.member, o.participants.standIn]).execute();
  const resolution = await one(db.insertInto('resolution').values({ ...org, meeting_id: o.meetingId, item_id: o.items.hiring, resolution_year: o.year, resolution_no: 1, wording_encrypted: encrypt(`Zustimmung zu ${EMPLOYEE.last} verweigert`), votes_yes: 4, votes_no: 0, votes_abstained: 0 }).returning('id'));
  ids = {
    cases: o.caseId, meetings: o.meetingId, 'agenda-items': o.items.hiring, participants: o.participants.absent, mandates: o.mandates.member, 'council-terms': o.termId, resolutions: resolution,
    replies: await one(db.insertInto('case_reply').values({ ...org, case_id: o.caseId, kind: 'ask_documents', written_on: o.today, reasons_encrypted: encrypt(`Unterlagen zu ${EMPLOYEE.last}`) }).returning('id')),
    absences: await one(db.insertInto('absence').values({ ...org, mandate_id: o.mandates.absent, starts_on: o.today, ends_on: addDays(o.today, 3), reason: 'leave' }).returning('id')),
    imports: await one(db.insertInto('import_run').values({ ...org, layout: 'cases', file_name: 'x.csv', rows_encrypted: encrypt(`[["${EMPLOYEE.last}"]]`) }).returning('id')),
  };
  tokens = await agentTokens(ctx, o);
  const doc = app.swagger() as unknown as { paths: Record<string, Record<string, { operationId: string; tags?: string[] }>> };
  const RAW = /^post(Cases|Replies|AgendaItems)IdFiles$|^postMeetingsIdMinutesFiles$|^postImports$/;
  routes = Object.entries(doc.paths).flatMap(([path, ops]) => Object.entries(ops)
    .filter(([, op]) => op.tags?.some((t) => ['council', 'cases', 'meetings'].includes(t)) || op.operationId in RIGHTS)
    .map(([method, op]) => ({ op: op.operationId, method: method.toUpperCase(), path: path.replace('/api/v1', ''), raw: RAW.test(op.operationId) })));
});

async function hit(r: Route, auth: Record<string, string>): Promise<Answer> {
  const path = r.path.replace(/([\w-]+)\/\{id\}/g, (_, segment: string) => `${segment}/${ids[segment] ?? ID}`).replace('{fileId}', ID);
  const res = await app.inject({
    method: r.method as 'POST', url: `/api/v1${path}${query()[r.op] ?? ''}`,
    headers: { ...auth, 'if-match': '*', ...(r.method === 'POST' ? { 'idempotency-key': crypto.randomUUID() } : {}), ...(r.raw ? { 'content-type': 'application/octet-stream', 'x-file-name': 'angriff.csv' } : {}) },
    ...(r.method === 'GET' ? {} : { payload: r.raw ? Buffer.from('Name\nAngriff') : ((bodies[r.op] ?? {}) as object) }),
  });
  return { status: res.statusCode, type: res.statusCode >= 400 ? String(res.json().type).split('/').at(-1)! : '', body: res.body };
}
/** `operation → status type` for every route whose answer is not the expected one. */
async function unexpected(auth: Record<string, string> | (() => Promise<Record<string, string>>), ok: (r: Route, a: Answer) => boolean, only: (r: Route) => boolean = () => true) {
  const out: string[] = [];
  for (const r of routes.filter(only)) {
    const a = await hit(r, typeof auth === 'function' ? await auth() : auth);
    if (!ok(r, a)) out.push(`${r.op} → ${a.status} ${a.type}`);
  }
  return out;
}
const as = (who: Who) => ({ cookie: o.cookies[who] });
const reads = (r: Route) => r.method === 'GET' || r.op === 'postCasesSearch';
const rank = { none: 0, read: 1, write: 2 } as Record<string, number>;

describe('the routes', () => {
  it('are exactly those of the design, with their marks', () => {
    expect(routes.map((r) => r.op).sort()).toEqual(Object.keys(RIGHTS).sort());
    const marked = (mark: string) => Object.keys(RIGHTS).filter((op) => /^[SAI]+$/.test(right(op).marks) && right(op).marks.includes(mark)).sort();
    expect(routes.filter((r) => r.method === 'POST' && `/api/v1${r.path.replace(/\{(\w+)\}/g, ':$1')}` in IDEMPOTENT_ROUTES).map((r) => r.op).sort()).toEqual(marked('I'));
    expect(AGENT_OPERATIONS.filter((op) => !['getAuthMe', 'getTasks', 'postTasks'].includes(op)).sort()).toEqual(marked('A'));
    expect([...Object.keys(bodies), ...Object.keys(query())].filter((op) => !(op in RIGHTS))).toEqual([]);
  });
});

describe('attacks', () => {
  it('visitors reach nothing', async () => {
    expect(await unexpected({}, (_, a) => a.status === 401)).toEqual([]);
  });

  it('every role reaches what its rights allow, and nothing else', async () => {
    const roles = (await o.as('chair').get('/roles')).body as { name: string; permissions: Record<string, string> }[];
    for (const [who, name] of [['chair', 'Vorsitz'], ['deputy', 'Vorsitz'], ['member', 'Mitglied'], ['office', 'Büro'], ['officeCases', 'Büro mit Personalfällen']] as const) {
      const { permissions } = roles.find((x) => x.name === name)!;
      const allowed = (r: Route) => { const { module, level, own } = right(r.op); return own === 'account' || own === 'mandate' || rank[permissions[module] ?? 'none']! >= rank[level]!; };
      expect(await unexpected(as(who), (_, a) => a.type === 'forbidden', (r) => !allowed(r)), name).toEqual([]);
      expect(await unexpected(as(who), (_, a) => a.type !== 'forbidden' && a.status !== 400 && (a.status !== 422 || a.type === 'agenda-admitted'), (r) => allowed(r) && r.op !== 'postCouncilSetup'), name).toEqual([]);
    }
  });

  it('a stand-in and a guest reach only the routes for their own meeting, and those without a running mandate nothing', async () => {
    const own = (r: Route) => !!right(r.op).own;
    for (const who of ['standIn', 'guest'] as const) {
      expect(await unexpected(as(who), (_, a) => a.type === 'own-meetings-only', (r) => !own(r)), who).toEqual([]);
      expect(await unexpected(as(who), (_, a) => !['own-meetings-only', 'no-mandate', 'forbidden'].includes(a.type), (r) => own(r) && right(r.op).own === 'meeting'), who).toEqual([]);
    }
    for (const who of ['substitute', 'former'] as const) expect(await unexpected(as(who), (_, a) => a.type === 'no-mandate', (r) => right(r.op).own !== 'account'), who).toEqual([]);
    // The day after: the stand-in is a substitute again, the SBV keeps a role that opens only meetings to come.
    await moveMeeting(ctx, o, -1);
    try {
      expect(await unexpected(as('standIn'), (_, a) => a.type === 'no-mandate', (r) => right(r.op).own !== 'account')).toEqual([]);
      expect(await unexpected(as('guest'), (_, a) => a.status >= 400 || !a.body.includes(o.meetingId), (r) => own(r) && reads(r))).toEqual([]);
    } finally {
      await moveMeeting(ctx, o, 0);
    }
  });

  it('nobody without the right to cases ever reads the name of an employee', async () => {
    for (const who of ['office', 'guest', 'substitute', 'former'] as const) expect(await unexpected(as(who), (_, a) => !a.body.includes(EMPLOYEE.last), reads), who).toEqual([]);
    // Emil stands in for the item with this case; everywhere else the name stays closed to him too.
    expect(await unexpected(as('standIn'), (_, a) => !a.body.includes(EMPLOYEE.last), (r) => reads(r) && r.op !== 'getAgendaItemsId')).toEqual([]);
    // Not even the list of a member shows it, only the case itself.
    for (const op of ['getCases', 'getMeetings', 'getMeetingsId', 'getMeetingsIdChecks', 'getRetention']) expect(await unexpected(as('member'), (_, a) => !a.body.includes(EMPLOYEE.last), (r) => r.op === op), op).toEqual([]);
  });

  it('another organisation finds nothing, whatever its rights', async () => {
    const { createCouncil } = await import('../../src/server/br/council.ts');
    const { hashPassword } = await import('../../src/server/auth/password.ts');
    const { org } = await db.transaction().execute(async (tx) => createCouncil(tx, { name: 'Anderer Betriebsrat', isDemo: false, hostname: null, admin: { email: 'fremd@example.org', name: 'Fremder Vorsitz', passwordHash: await hashPassword('ein-sehr-langes-passwort') } }));
    await db.insertInto('council_settings').values({ organization_id: org.id, employer_name: 'x', establishment: 'x', land: 'BE', over_twenty: true, hosting_shape: 'council' }).execute();
    const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'fremd@example.org', password: 'ein-sehr-langes-passwort' } });
    await db.updateTable('session').set({ mfa_at: new Date() }).execute();
    const foreign = { cookie: String(login.headers['set-cookie']).split(';')[0]! };
    const withId = (r: Route) => r.path.includes('{id}');
    // 404 on each: a 400 would mean the request never reached the check, so BODIES needs a line.
    expect(await unexpected(foreign, (_, a) => a.status === 404, withId)).toEqual([]);
    expect(await unexpected(foreign, (_, a) => !a.body.includes(EMPLOYEE.last) && !a.body.includes(o.caseId) && !a.body.includes(o.meetingId) && !a.body.includes('Beispielwerk'), (r) => !withId(r) && reads(r))).toEqual([]);
  });

  it('critical actions ask for a fresh confirmation', async () => {
    await db.updateTable('session').set({ mfa_at: new Date(Date.now() - 3_600_000) }).execute();
    try {
      const critical = (r: Route) => /^[SAI]+$/.test(right(r.op).marks) && right(r.op).marks.includes('S');
      expect(await unexpected(as('chair'), (_, a) => a.type === 'step-up-required', critical)).toEqual([]);
      expect(await unexpected(as('chair'), (_, a) => a.type !== 'step-up-required', (r) => !critical(r) && r.op !== 'postCouncilSetup')).toEqual([]);
    } finally {
      await db.updateTable('session').set({ mfa_at: new Date() }).execute();
    }
  });

  it('a second factor, once the council wants it, closes the cases to those without one and nothing else', async () => {
    await db.updateTable('council_settings').set({ factor_for_cases: true }).where('organization_id', '=', o.organizationId).execute();
    try {
      const cases = (r: Route) => right(r.op).module === 'cases';
      expect(await unexpected(as('member'), (_, a) => a.type === 'totp-required', cases)).toEqual([]);
      expect(await unexpected(as('member'), (_, a) => a.type !== 'totp-required' && !a.body.includes(EMPLOYEE.last), (r) => !cases(r) && reads(r))).toEqual([]);
      // Otto has one.
      expect(await unexpected(as('chair'), (_, a) => a.type !== 'totp-required', cases)).toEqual([]);
    } finally {
      await db.updateTable('council_settings').set({ factor_for_cases: false }).execute();
    }
  });
});

describe('agents and API keys', () => {
  let calls = 0;
  /** A personal token takes a limited number of calls a minute: a fresh one every 40 calls. */
  const agent = async () => {
    if (++calls % 40 === 0) tokens = { ...tokens, agent: (await o.as('chair').post('/personal-tokens', { name: `Agent ${calls}`, access: 'write' })).body.token };
    return { authorization: `Bearer ${tokens.agent}` };
  };
  const both = () => [agent, async () => ({ authorization: `Bearer ${tokens.apiKey}` })];
  const OTHERS = ['/persons', '/files', '/audit-events', '/overview/counts', '/organization', '/users'];

  it('switched off, as every council starts: everything is closed', async () => {
    await db.updateTable('council_settings').set({ agents_enabled_at: null, agents_enabled_by: null, agents_resolution_on: null }).execute();
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'agents-disabled')).toEqual([]);
      for (const url of ['/auth/me', '/tasks', ...OTHERS]) expect((await app.inject({ url: `/api/v1${url}`, headers: await auth() })).json().type, url).toMatch(/agents-disabled$/);
    }
  });

  it('switched on: dates, neutral titles and deadlines, never a case, a name, a vote or the minutes', async () => {
    await enableAgents(ctx);
    const open = (r: Route) => AGENT_OPERATIONS.includes(r.op);
    for (const auth of both()) {
      expect(await unexpected(auth, (_, a) => a.type === 'person-required', (r) => !open(r))).toEqual([]);
      expect(await unexpected(auth, (_, a) => !['person-required', 'forbidden', 'agents-disabled'].includes(a.type) && !a.body.includes(EMPLOYEE.last) && !a.body.includes('Muster'), open)).toEqual([]);
      for (const url of OTHERS) expect((await app.inject({ url: `/api/v1${url}`, headers: await auth() })).json().type, url).toMatch(/person-required$/);
    }
  });

  it('is offered exactly the open list as tools', async () => {
    tokens = await agentTokens(ctx, o);
    expect((await names(app, tokens.agent)).sort()).toEqual([...AGENT_OPERATIONS].sort());
  });
});
