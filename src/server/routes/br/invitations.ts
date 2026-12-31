import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { idParam, type ReplyReason } from '../../../shared/br/common.ts';
import { standInProposal } from '../../../shared/br/council.ts';
import { cancelAnswer, cancelInput, guestInput, invitationAnswer, invitationInput, participant, replyInput, standInInput } from '../../../shared/br/meetings.ts';
import type { UiLang } from '../../../shared/lang.ts';
import { addDays } from '../../../shared/dates.ts';
import { audit } from '../../audit.ts';
import { requireActor } from '../../auth/session.ts';
import { addItem, assertAhead, createMeeting, deliver, invitedSeats, isDraft, itemsOf, type Letter, lockMeeting, markInvited, type Meeting, meetingDetail, openMeeting, peopleOf, type Person, personDto, prevented, seatMembers, sendLetters } from '../../br/meetings.ts';
import { refusal } from '../../br/refusals.ts';
import { proposeStandIn } from '../../br/standIn.ts';
import type { Db } from '../../db.ts';
import { notFound, Problem } from '../../http/problem.ts';
import { sendFile } from '../../http/upload.ts';
import { renderInvitation } from '../../pdf/br/invitation.ts';
import { type Actor, can } from '../../policy.ts';
import { orgToday } from '../../tenant.ts';

const tags = ['meetings'];

/** Who comes: invitation, replies, stand-ins, guests, cancelling. */
export const invitationRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  /** The meeting of a participant, held still, with everybody on its list. */
  const locked = async (tx: Db, actor: Actor, participantId: string) => {
    const at = await tx.selectFrom('participant').select('meeting_id').where('id', '=', participantId).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!at) throw notFound('Person');
    const m = await lockMeeting(tx, actor.organizationId, at.meeting_id), people = await peopleOf(tx, m.id);
    const p = people.find((x) => x.id === participantId);
    if (!p) throw notFound('Person');
    return { m, people, p };
  };
  const one = async (actor: Actor, meetingId: string, id: string) => personDto(actor)((await peopleOf(db, meetingId)).find((p) => p.id === id)!);

  app.post('/meetings/:id/guests', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Gast zur Sitzung nehmen: SBV, JAV, Gewerkschaft, Sachverständige', params: idParam, body: guestInput, response: { 201: participant } } }, async (req, reply) => {
    const actor = requireActor(req);
    const b = req.body;
    const id = await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      const d = 'mandateId' in b ? await tx.selectFrom('mandate').select(['kind', 'person_id']).where('id', '=', b.mandateId).where('organization_id', '=', actor.organizationId).executeTakeFirst() : null;
      if (d === undefined) throw notFound('Mandat');
      const p = await tx.insertInto('participant').values({
        organization_id: actor.organizationId, meeting_id: m.id, role: 'guest',
        ...('mandateId' in b ? { mandate_id: b.mandateId, guest_kind: d!.kind === 'sbv' || d!.kind === 'jav' ? d!.kind : 'other' } : { guest_name: b.name, guest_kind: b.kind }),
      }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'participant.added', entityType: 'participant', entityId: p.id, personId: d?.person_id, diff: { role: [null, 'guest'] } });
      return p.id;
    });
    reply.status(201);
    return one(actor, req.params.id, id);
  });

  app.delete('/participants/:id', { config: { right: 'meetings:write' }, schema: { tags, summary: 'Jemanden aus der Liste nehmen, solange keine Einladung verschickt ist', params: idParam, response: { 204: z.null() } } }, async (req, reply) => {
    const actor = requireActor(req);
    await db.transaction().execute(async (tx) => {
      const { p } = await locked(tx, actor, req.params.id);
      if (p.invited_at) throw refusal('participant_invited');
      if (p.role === 'member') throw new Problem(409, 'member-stays', 'Jedes Mitglied steht auf der Liste.', 'Wer nicht kann, sagt ab. Dann lädst Du ein Ersatzmitglied.');
      await tx.deleteFrom('participant').where('id', '=', p.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'participant.removed', entityType: 'participant', entityId: p.id, personId: p.person_id, diff: { role: [p.role, null] } });
    });
    return reply.status(204).send(null);
  });

  app.post('/meetings/:id/invitation', { config: { right: 'council:write' }, schema: { tags, summary: 'Einladen; ein zweiter Aufruf verschickt die Ergänzung (Vorsitz)', params: idParam, body: invitationInput, response: { 200: invitationAnswer } } }, async (req) => {
    const actor = requireActor(req);
    const run = await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      // Once the session is open a new item needs the vote of those present, not a mail.
      if (m.opened) throw refusal('meeting_over');
      if (isDraft(m)) throw refusal('meeting_draft');
      await assertAhead(tx, m);
      await seatMembers(tx, m.id);
      const items = (await itemsOf(tx, m.id)).filter((i) => !i.dropped_at);
      if (items.some(isDraft)) throw refusal('agenda_draft', 'Übernimm oder lösche zuerst die Entwürfe auf der Tagesordnung.');
      if (!items.length) throw new Problem(409, 'agenda-empty', 'Auf der Tagesordnung steht noch nichts.', 'Zur Einladung gehört die Tagesordnung.');
      const fresh = items.filter((i) => !i.announced_at);
      const whole = (p: Person) => !p.invited_at || p.mail_failed;
      const due = (await peopleOf(tx, m.id)).filter((p) => (whole(p) || (fresh.length > 0 && !p.only_item_id)) && !(p.role === 'stand_in' && p.answer === 'no'));
      if (!due.length && !fresh.length) throw new Problem(409, 'nothing-new', 'Es gibt nichts Neues zu verschicken.', 'Alle auf der Liste haben die Einladung mit allen Punkten.');
      // A supplement after the notice period, or on the day itself, announces nothing in time: all present have to agree first (§ 29 (2) sentence 3).
      const { invite_days } = await tx.selectFrom('council_settings').select('invite_days').where('organization_id', '=', m.organization_id).executeTakeFirstOrThrow();
      const today = await orgToday(tx, m.organization_id), late = !!m.invited_at && (today >= m.held_on || addDays(today, invite_days ?? 0) > m.held_on);
      if (fresh.length) await tx.updateTable('agenda_item').set({ announced_at: new Date(), announced_late: late }).where('id', 'in', fresh.map((i) => i.id)).execute();
      if (!m.invited_at) await tx.updateTable('meeting').set({ invited_at: new Date() }).where('id', '=', m.id).execute();
      const mailed = await markInvited(tx, due, req.body.byHand);
      await audit(tx, actor.organizationId, actor, { action: m.invited_at ? 'meeting.supplemented' : 'meeting.invited', entityType: 'meeting', entityId: m.id, diff: { people: [null, due.length], items: [null, fresh.length] } });
      const letters = mailed.map((to): Letter => ({ to, key: 'meeting_invitation', first: whole(to), items: whole(to) ? items.filter((i) => !to.only_item_id || i.id === to.only_item_id) : fresh }));
      return { m, letters, byHand: due.length - mailed.length };
    });
    const { sent, failed } = await deliver(db, run.m, run.letters);
    return { sent, failed, byHand: run.byHand, supplement: !!run.m.invited_at, meeting: await meetingDetail(db, actor, run.m.id) };
  });

  app.get('/meetings/:id/invitation.pdf', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Einladung zum Ausdrucken (PDF)', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    await openMeeting(db, actor, req.params.id);
    const org = await db.selectFrom('organization').selectAll().where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const meeting = await meetingDetail(db, actor, req.params.id);
    const pdf = await renderInvitation({ council: { name: org.name, street: org.street, postalCode: org.postal_code, city: org.city, email: org.email }, meeting, demo: org.is_demo });
    return sendFile(reply, { name: `Einladung-${meeting.heldOn}.pdf`, mime_type: 'application/pdf' }, pdf, true);
  });

  /** Enters a reply; answers whether somebody has to come in their place now who did not before. */
  async function answer(tx: Db, actor: Actor, p: Person, r: { reply: 'yes' } | { reply: 'no'; reason: ReplyReason }) {
    const reason = r.reply === 'no' ? r.reason : null;
    await tx.updateTable('participant').set({ reply: r.reply, reply_reason: reason, replied_at: new Date() }).where('id', '=', p.id).execute();
    await audit(tx, actor.organizationId, actor, { action: 'participant.replied', entityType: 'participant', entityId: p.id, personId: p.person_id, diff: { reply: [p.reply, r.reply] } });
    return p.role !== 'guest' && !prevented(p) && prevented({ ...p, answer: r.reply, why: reason });
  }

  app.put('/meetings/:id/reply', { config: { right: 'meetings:read', own: 'meeting' }, schema: { tags, summary: 'Für sich selbst zusagen oder absagen', params: idParam, body: replyInput, response: { 200: participant } } }, async (req) => {
    const actor = requireActor(req);
    const { m, own, tell } = await db.transaction().execute(async (tx) => {
      await openMeeting(tx, actor, req.params.id);
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      await assertAhead(tx, m);
      const seats = (await invitedSeats(tx, actor).select('p.id').where('p.meeting_id', '=', m.id).execute()).map((s) => s.id);
      const own = (await peopleOf(tx, m.id)).filter((p) => seats.includes(p.id));
      if (!own.length) throw notFound('Einladung');
      let tell = false;
      for (const p of own) tell = (await answer(tx, actor, p, req.body)) || tell;
      return { m, own, tell };
    });
    if (tell) await sendLetters(db, m, (await chairs(db, m)).filter((c) => c.id !== actor.userId && c.email).map((to) => ({ to, key: 'meeting_reply_no' })));
    return one(actor, m.id, own[0]!.id);
  });

  app.put('/participants/:id/reply', { config: { right: 'council:write' }, schema: { tags, summary: 'Zusage oder Absage eintragen, die jemand mitgeteilt hat (Vorsitz)', params: idParam, body: replyInput, response: { 200: participant } } }, async (req) => {
    const actor = requireActor(req);
    const { m, p } = await db.transaction().execute(async (tx) => {
      const found = await locked(tx, actor, req.params.id);
      await assertAhead(tx, found.m);
      await answer(tx, actor, found.p, req.body);
      return found;
    });
    return one(actor, m.id, p.id);
  });

  app.get('/participants/:id/stand-in', { config: { right: 'meetings:read' }, schema: { tags, summary: 'Vorschlag, wer als Ersatz kommt, mit Begründung', params: idParam, querystring: z.object({ itemId: z.uuid().optional() }), response: { 200: standInProposal } } }, async (req) => {
    const actor = requireActor(req);
    const { m, p } = await db.transaction().execute((tx) => locked(tx, actor, req.params.id));
    if (p.role !== 'member' || (p.answer === 'no' && p.why === 'not_prevented')) return { candidate: null, byHand: null, passedOver: [] };
    const proposal = await proposeStandIn(db, actor.organizationId, { mandateId: p.mandate_id!, day: m.held_on, meetingId: m.id, itemId: req.query.itemId });
    // "Affected" says whom a personnel case is about.
    return can(actor, 'cases', 'read') ? proposal : { ...proposal, passedOver: proposal.passedOver.filter((x) => x.why !== 'affected') };
  });

  app.post('/participants/:id/stand-in', { config: { right: 'council:write' }, schema: { tags, summary: 'Ersatzmitglied laden (Vorsitz)', params: idParam, body: standInInput, response: { 201: participant } } }, async (req, reply) => {
    const actor = requireActor(req);
    const { mandateId, itemId = null, note } = req.body;
    const run = await db.transaction().execute(async (tx) => {
      const { m, people, p } = await locked(tx, actor, req.params.id);
      await assertAhead(tx, m);
      const items = (await itemsOf(tx, m.id)).filter((i) => !i.dropped_at);
      if (itemId && !items.some((i) => i.id === itemId)) throw notFound('Punkt');
      // For one item the chair says who is affected; for the whole meeting somebody has to be unable to come.
      if (p.role !== 'member' || (!itemId && !prevented(p))) throw new Problem(409, 'not-prevented', 'Ersatz kommt nur für ein Mitglied, das verhindert ist.', 'Trag zuerst die Absage mit ihrem Grund ein. Wer kommen könnte, aber nicht will, wird nicht ersetzt.');
      const overlaps = (x: Person) => x.role === 'stand_in' && x.answer !== 'no' && (!x.only_item_id || !itemId || x.only_item_id === itemId);
      if (people.some((x) => overlaps(x) && x.stands_for === p.id)) throw refusal('participant_one_stand_in');
      if (people.some((x) => overlaps(x) && x.mandate_id === mandateId)) throw refusal('participant_once');
      const d = await tx.selectFrom('mandate').select(['person_id', 'list_label', 'list_place', 'votes']).where('id', '=', mandateId).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (!d) throw notFound('Mandat');
      const candidate = note ? null : (await proposeStandIn(tx, actor.organizationId, { mandateId: p.mandate_id!, day: m.held_on, meetingId: m.id, itemId: itemId ?? undefined })).candidate;
      if (!note && candidate?.mandateId !== mandateId) throw new Problem(422, 'stand-in-reason', 'Warum kommt diese Person?', 'Sie ist nicht der Vorschlag nach der Reihenfolge. Trag den Grund ein.');
      const why = candidate?.rule === 'by_votes' ? `Nächste nach Stimmen (${d.votes})` : `Nächster Platz auf der Liste (${d.list_label} ${d.list_place})`;
      const { id } = await tx.insertInto('participant').values({
        organization_id: actor.organizationId, meeting_id: m.id, role: 'stand_in', mandate_id: mandateId, stands_for: p.id, only_item_id: itemId, rule: candidate?.rule ?? 'by_hand', rule_note: note ?? why, decided_by: actor.userId,
      }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'participant.stand_in', entityType: 'participant', entityId: id, personId: d.person_id, diff: { rule: [null, candidate?.rule ?? 'by_hand'], oneItem: [null, !!itemId] } });
      // Before the invitation the stand-in waits on the list like everybody else.
      const mailed = m.invited_at ? await markInvited(tx, (await peopleOf(tx, m.id)).filter((x) => x.id === id)) : [];
      return { m, id, letters: mailed.map((to): Letter => ({ to, key: 'meeting_invitation', first: true, items: items.filter((i) => i.announced_at && (!itemId || i.id === itemId)) })) };
    });
    await deliver(db, run.m, run.letters);
    reply.status(201);
    return one(actor, run.m.id, run.id);
  });

  app.post('/meetings/:id/cancel', { config: { right: 'council:write' }, schema: { tags, summary: 'Sitzung absagen, auf Wunsch gleich an einem anderen Tag neu anlegen (Vorsitz)', params: idParam, body: cancelInput, response: { 200: cancelAnswer } } }, async (req) => {
    const actor = requireActor(req);
    const { reason, copyTo } = req.body;
    const { m, people, copyId } = await db.transaction().execute(async (tx) => {
      const m = await lockMeeting(tx, actor.organizationId, req.params.id);
      if (m.opened) throw refusal('meeting_over');
      const people = await peopleOf(tx, m.id);
      await tx.updateTable('meeting').set({ cancelled_at: new Date(), cancel_reason: reason }).where('id', '=', m.id).execute();
      await audit(tx, actor.organizationId, actor, { action: 'meeting.cancelled', entityType: 'meeting', entityId: m.id, diff: { copied: [null, !!copyTo] } });
      return { m, people, copyId: copyTo ? await copy(tx, actor, m, copyTo) : null };
    });
    const letters = people.filter((p) => p.invited_at && p.email && p.channel === 'email').map((to): Letter => ({ to, key: 'meeting_cancelled' }));
    const told = (await sendLetters(db, m, letters)).length;
    return { told, failed: letters.length - told, copyId };
  });
};

/** The same items on another day, with cases, wording and papers; it waits for its own invitation. Video needs a new day to object. */
async function copy(tx: Db, actor: Actor, m: Meeting, to: { heldOn: string; startsAt: string; place: string }) {
  const id = await createMeeting(tx, actor, { ...to, kind: m.kind });
  for (const i of await itemsOf(tx, m.id)) {
    if (i.dropped_at) continue;
    const { title, goal, majority, jav_votes, proposal_encrypted, case_id, via_agent, adopted_at } = i;
    const { id: itemId } = await addItem(tx, actor, id, { title, goal, majority, jav_votes, proposal_encrypted, case_id, via_agent, adopted_at });
    const papers = await tx.selectFrom('attachment as a').innerJoin('file as f', 'f.id', 'a.file_id').selectAll('a').select(['f.sha256', 'f.size_bytes', 'f.mime_type', 'f.name', 'f.uploaded_by']).where('a.item_id', '=', i.id).orderBy('a.created_at').execute();
    for (const { sha256, size_bytes, mime_type, name, uploaded_by, employer_secret, for_guests } of papers) {
      const f = await tx.insertInto('file').values({ organization_id: actor.organizationId, sha256, size_bytes, mime_type, name, uploaded_by, purpose: 'record' }).returning('id').executeTakeFirstOrThrow();
      await tx.insertInto('attachment').values({ file_id: f.id, organization_id: actor.organizationId, item_id: itemId, kind: 'paper', employer_secret, for_guests }).execute();
    }
  }
  await sql`insert into participant (organization_id, meeting_id, role, guest_name, guest_kind) select organization_id, ${id}, 'guest', guest_name, guest_kind from participant where meeting_id = ${m.id} and guest_name is not null`.execute(tx);
  return id;
}

/** Chair and deputy with a working account, for the mail about a decline. */
async function chairs(db: Db, m: Meeting) {
  const rows = await db.selectFrom('council_office as o').innerJoin('mandate as d', 'd.id', 'o.mandate_id').innerJoin('person_account as a', 'a.person_id', 'd.person_id').innerJoin('app_user as u', 'u.id', 'a.user_id')
    .select(['u.id', 'u.name', 'u.email', 'u.ui_language']).where('o.organization_id', '=', m.organization_id).where('d.term_id', '=', m.term_id).where('u.status', '=', 'active')
    .where(sql<boolean>`br_today(o.organization_id) <@ (daterange(o.starts_on, o.ends_on, '[]') * daterange(d.starts_on, d.ends_on, '[]'))`).execute();
  return rows.map((u) => ({ ...u, lang: (u.ui_language ?? 'de') as UiLang }));
}
