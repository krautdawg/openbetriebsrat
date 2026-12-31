import { type FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { GUEST_KINDS, REPLY_REASONS, type ReplyReason } from '../../../../shared/br/common.ts';
import type { CouncilPage } from '../../../../shared/br/council.ts';
import type { CheckList, MeetingDetail, Participant } from '../../../../shared/br/meetings.ts';
import type { StandInProposal } from '../../../../shared/br/standIn.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api, type ApiError } from '../../../lib/api.ts';
import { Failure, Opens, useAct } from './shared.tsx';

export const cannotCome = (p: Participant) => p.reply === 'no' && p.replyReason !== 'not_prevented';

/** Everybody on the list: what became of the invitation, what they said, and who comes in their place. */
export function People({ m, gaps, canWrite, chair }: { m: MeetingDetail; gaps: CheckList['gaps']; canWrite: boolean; chair: boolean }) {
  const tx = useText();
  const people = m.participants ?? [];
  const open = m.state === 'draft' || m.state === 'planned' || m.state === 'invited' || m.state === 'open';
  const row = (p: Participant) => <Row key={p.id} m={m} p={p} chair={chair && open} canWrite={canWrite && open} affectedBy={gaps.find((g) => g.key === 'affected_member' && g.participantId === p.id)?.itemId} standIns={people.filter((s) => s.standsFor === p.id)} />;
  const guests = people.filter((p) => p.role === 'guest');
  return (
    <section aria-labelledby="people">
      <h2 id="people">{tx('br.meetings.people')}</h2>
      <h3>{tx('br.meetings.members')}</h3>
      {/* A stand-in for the item of a case stands alone where the reader may not know whom the case is about. */}
      <ul className="leute">{people.filter((p) => p.role === 'member' || (p.role === 'stand_in' && !p.standsFor)).map(row)}</ul>
      {(!!guests.length || canWrite) && <h3>{tx('br.meetings.guests')}</h3>}
      {!!guests.length && <ul className="leute">{guests.map(row)}</ul>}
      {canWrite && open && <div className="actions-row"><Opens label={tx('br.meetings.addGuest')}>{(close) => <GuestForm m={m} onClose={close} />}</Opens></div>}
    </section>
  );
}

function Row({ m, p, chair, canWrite, affectedBy, standIns = [] }: { m: MeetingDetail; p: Participant; chair: boolean; canWrite: boolean; affectedBy?: string; standIns?: Participant[] }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const top = (id: string | null) => m.items.find((i) => i.id === id)?.position ?? '?';
  const answer = p.reply === 'yes' ? tx('br.meetings.comes') : p.reply === 'no' ? (p.replyReason ? tx(`br.meetings.away.${p.replyReason}`) : tx('br.meetings.away')) : p.invitation === 'none' ? null : tx('br.meetings.noAnswer');
  const whole = standIns.some((s) => s.reply !== 'no' && !s.onlyItemId);
  return (
    <li data-over={(p.role === 'stand_in' && p.reply === 'no') || undefined}>
      <p className="wer"><b>{p.name}</b>{p.guestKind && <span>, {tx(`br.meetings.guest.${p.guestKind}`)}</span>}</p>
      {p.role === 'stand_in' && <p className="meta">{tx(p.onlyItemId ? 'br.meetings.standsInItem' : 'br.meetings.standsIn', { n: top(p.onlyItemId) })}{p.ruleNote && ` ${p.ruleNote}`}</p>}
      <p className="meta">{[p.invitation !== 'none' && tx(`br.meetings.invitation.${p.invitation}`), answer].filter(Boolean).join(' · ') || tx('br.meetings.invitation.none')}</p>
      <Failure error={error} />
      {(chair || (canWrite && p.role !== 'member' && p.invitation === 'none')) && (
        <div className="leute-tun">
          {chair && <Opens quiet label={tx('br.meetings.enterReply')}>{(close) => <ReplyForm path={`/participants/${p.id}/reply`} p={p} onClose={close} intro={tx('br.meetings.enterReplyIntro', { name: p.name })} />}</Opens>}
          {chair && p.role === 'member' && cannotCome(p) && !whole && <Opens label={tx('br.meetings.inviteStandIn')}>{(close) => <StandInForm m={m} p={p} onClose={close} />}</Opens>}
          {chair && affectedBy && <Opens label={tx('br.meetings.inviteStandInItem', { n: top(affectedBy) })}>{(close) => <StandInForm m={m} p={p} itemId={affectedBy} onClose={close} />}</Opens>}
          {canWrite && p.role !== 'member' && p.invitation === 'none' && <button type="button" className="linklike auf" aria-busy={busy} onClick={() => void act(() => api(`/participants/${p.id}`, { method: 'DELETE' }))}>{tx('br.meetings.takeOff')}</button>}
        </div>
      )}
      {!!standIns.length && <ul className="leute">{standIns.map((s) => <Row key={s.id} m={m} p={s} chair={chair} canWrite={canWrite} />)}</ul>}
    </li>
  );
}

/** Yes or no with its reason: for oneself, or what somebody said on the phone. */
export function ReplyForm({ path, p, intro, onClose }: { path: string; p?: Participant; intro?: string; onClose: () => void }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const [value, setValue] = useState<'yes' | ReplyReason | null>(p?.reply === 'yes' ? 'yes' : (p?.replyReason ?? null));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (value && (await act(() => api(path, { method: 'PUT', body: value === 'yes' ? { reply: 'yes' } : { reply: 'no', reason: value } })))) onClose();
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)}>
      <fieldset className="form">
        <legend className="label">{intro ?? tx('br.meetings.ownReply')}</legend>
        {(['yes', ...REPLY_REASONS] as const).map((k) => <label key={k} className="check"><input type="radio" name="reply" required checked={value === k} onChange={() => setValue(k)} /> {tx(`br.meetings.reply.${k}`)}</label>)}
      </fieldset>
      {value === 'not_prevented' && <p className="hint">{tx('br.meetings.reply.notPreventedHint')}</p>}
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{tx('br.meetings.saveReply')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}

/** The person whose turn it is, or somebody chosen by hand with a reason. The app never picks on its own when a fact is missing. */
function StandInForm({ m, p, itemId, onClose }: { m: MeetingDetail; p: Participant; itemId?: string; onClose: () => void }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const proposal = useQuery({ queryKey: ['stand-in', p.id, itemId], queryFn: () => api<StandInProposal>(`/participants/${p.id}/stand-in${itemId ? `?itemId=${itemId}` : ''}`), retry: false });
  const council = useQuery({ queryKey: ['council'], queryFn: () => api<CouncilPage>('/council'), retry: false });
  const [byHand, setByHand] = useState(false);
  if (proposal.isPending) return <div className="skeleton" style={{ height: 96 }} />;
  const c = proposal.data?.candidate;
  const hand = byHand || !c;
  const invite = (body: object) => act(() => api(`/participants/${p.id}/stand-in`, { method: 'POST', body: { ...body, itemId } }));
  const substitutes = council.data?.mandates.filter((d) => d.kind === 'substitute' && d.startsOn <= m.heldOn && (!d.endsOn || d.endsOn >= m.heldOn)) ?? [];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await invite(hand ? { mandateId: f.get('mandateId'), note: f.get('note') } : { mandateId: c.mandateId })) onClose();
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} aria-label={tx('br.meetings.inviteStandIn')}>
      <Failure error={proposal.error as ApiError} />
      {c && !byHand && <p>{tx(`br.meetings.next.${c.rule}`, { name: c.name })}</p>}
      {proposal.data?.byHand && <p>{tx(`br.meetings.byHand.${proposal.data.byHand}`)}</p>}
      {!!proposal.data?.passedOver.length && <ul className="meta">{proposal.data.passedOver.map((x) => <li key={x.mandateId}>{x.name}: {tx(`br.meetings.passed.${x.why}`)}</li>)}</ul>}
      {hand && (
        <>
          <Failure error={council.error as ApiError} />
          <div className="field">
            <label htmlFor="s-who">{tx('br.meetings.standInWho')}</label>
            <select id="s-who" name="mandateId" className="select" required defaultValue="">
              <option value="" disabled>{tx('br.meetings.choose')}</option>
              {substitutes.map((d) => <option key={d.id} value={d.id}>{[d.person.name, d.listLabel && `${d.listLabel} ${d.listPlace ?? ''}`.trim()].filter(Boolean).join(', ')}</option>)}
            </select>
          </div>
          <Field label={tx('br.meetings.standInWhy')} name="note" required minLength={3} maxLength={500} hint={tx('br.meetings.standInWhyHint')} error={error?.fieldError('note')} />
        </>
      )}
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{hand ? tx('br.meetings.inviteChosen') : tx('br.meetings.inviteName', { name: c.name })}</button>
        {c && !byHand && <button type="button" className="btn btn-ghost" onClick={() => setByHand(true)}>{tx('br.meetings.somebodyElse')}</button>}
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}

function GuestForm({ m, onClose }: { m: MeetingDetail; onClose: () => void }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const council = useQuery({ queryKey: ['council'], queryFn: () => api<CouncilPage>('/council'), retry: false });
  // SBV, JAV and office of the council that are not on the list, for example taken off by mistake.
  const own = council.data?.mandates.filter((d) => ['sbv', 'jav', 'office'].includes(d.kind) && !m.participants?.some((p) => p.mandateId === d.id)) ?? [];
  const [who, setWho] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await act(() => api(`/meetings/${m.id}/guests`, { method: 'POST', body: who ? { mandateId: who } : { name: f.get('name'), kind: f.get('kind') } }))) onClose();
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} aria-label={tx('br.meetings.addGuest')}>
      {!!own.length && (
        <div className="field">
          <label htmlFor="g-who">{tx('br.meetings.guestWho')}</label>
          <select id="g-who" className="select" value={who} onChange={(e) => setWho(e.target.value)}><option value="">{tx('br.meetings.guestOutside')}</option>{own.map((d) => <option key={d.id} value={d.id}>{d.person.name}</option>)}</select>
        </div>
      )}
      {!who && (
        <>
          <Field label={tx('br.meetings.guestName')} name="name" required minLength={2} maxLength={160} error={error?.fieldError('name')} hint={tx('br.meetings.guestHint')} />
          <div className="field">
            <label htmlFor="g-kind">{tx('br.meetings.guestKind')}</label>
            <select id="g-kind" name="kind" className="select" defaultValue="union">{GUEST_KINDS.map((k) => <option key={k} value={k}>{tx(`br.meetings.guest.${k}`)}</option>)}</select>
          </div>
        </>
      )}
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{tx('br.meetings.guestAdd')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}
