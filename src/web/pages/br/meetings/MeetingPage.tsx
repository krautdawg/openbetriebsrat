import { type FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CheckList, MeetingDetail } from '../../../../shared/br/meetings.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { SessionLink } from '../session/index.tsx';
import { Agenda } from './Agenda.tsx';
import { MeetingForm, WhenFields, whenOf } from './MeetingForm.tsx';
import { People, ReplyForm } from './People.tsx';
import { Failure, joined, Opens, Sent, useAct, useLongDay } from './shared.tsx';

export function MeetingPage({ me, id }: { me: Me; id: string }) {
  const tx = useText();
  const fmt = useFormat();
  const long = useLongDay();
  const canWrite = me.permissions.meetings === 'write', chair = me.permissions.council === 'write', canRead = me.permissions.meetings !== 'none';
  const q = useQuery({ queryKey: ['meeting', id], queryFn: () => api<MeetingDetail>(`/meetings/${id}`), retry: false });
  const m = q.data;
  const ahead = !!m && !['cancelled', 'signed'].includes(m.state) && m.heldOn >= todayLocal();
  const checks = useQuery({ queryKey: ['meeting-checks', id], queryFn: () => api<CheckList>(`/meetings/${id}/checks`), enabled: canRead && ahead });
  const { act, busy, error } = useAct();
  const [editing, setEditing] = useState(false);
  const title = m ? tx(m.kind === 'extra' ? 'br.meetings.titleExtra' : 'br.meetings.titleOn', { day: long(m.heldOn) }) : tx('br.meetings.title');
  useTitle(title);
  if (q.error) return <div className="page"><PageHead title={tx('br.meetings.title')} /><Failure error={q.error as ApiError} /><p><Link to="/sitzungen">{tx('br.meetings.toList')}</Link></p></div>;
  if (!m) return <div className="page"><div className="skeleton" style={{ height: 200 }} /></div>;
  const gaps = checks.data?.gaps ?? [];
  const change = async (body: Record<string, unknown>) => { if (await act(() => api(`/meetings/${id}`, { method: 'PATCH', body, ifMatch: m.version }))) setEditing(false); };
  const intro = [`${tx('br.meetings.at', { time: m.startsAt })}, ${m.place}.`, m.remoteUntil && tx('br.meetings.remoteLine', { day: fmt.day(m.remoteUntil) }), m.invitedAt && tx('br.meetings.invitedOn', { day: fmt.date(m.invitedAt) })].filter(Boolean).join(' ');
  return (
    <div className="page meeting">
      <PageHead title={title} intro={intro} actions={<>
        <SessionLink meeting={m} />
        {canWrite && !m.invitedAt && ahead && m.state !== 'draft' && !editing && <button type="button" className="btn" onClick={() => setEditing(true)}>{tx('br.meetings.change')}</button>}
        {canRead && m.state !== 'cancelled' && m.items.some((i) => !i.draft) && <a className="btn" href={`/api/v1/meetings/${id}/invitation.pdf`} target="_blank" rel="noreferrer">{tx('br.meetings.pdf')}</a>}
      </>} />
      {editing && <MeetingForm meeting={m} busy={busy} error={error} onSubmit={(b) => void change(b)} onClose={() => setEditing(false)} />}
      {m.state === 'cancelled' && <p className="alert alert-warn" role="note"><b>{tx('br.meetings.cancelledNote')}</b> {m.cancelReason}</p>}
      {m.state === 'draft' && <Draft m={m} canWrite={canWrite} />}
      {ahead && m.state === 'invited' && <OwnReply m={m} />}
      <div className="sitzung">
        <Agenda m={m} gaps={ahead ? gaps : []} canWrite={canWrite} canCases={me.permissions.cases === 'write'} />
        <div className="neben">
          {canRead && ahead && m.state !== 'draft' && <Invitation m={m} checks={checks.data} chair={chair} canWrite={canWrite} />}
          <People m={m} gaps={gaps} canWrite={canWrite && ahead} chair={chair && ahead} />
          {ahead && m.state !== 'draft' && (canWrite || chair) && <End m={m} chair={chair} />}
        </div>
      </div>
    </div>
  );
}

function Draft({ m, canWrite }: { m: MeetingDetail; canWrite: boolean }) {
  const tx = useText();
  const navigate = useNavigate();
  const { act, busy, error } = useAct();
  return (
    <div className="entwurf" role="note">
      <p>{tx('br.meetings.draftMeeting')}</p>
      {canWrite && <div className="actions-row">
        <button type="button" className="btn btn-primary" aria-busy={busy} onClick={() => void act(() => api(`/meetings/${m.id}/adopt`, { method: 'POST' }))}>{tx('br.meetings.adoptMeeting')}</button>
        <button type="button" className="btn btn-danger" aria-busy={busy} onClick={() => void act(async () => { await api(`/meetings/${m.id}`, { method: 'DELETE' }); await navigate('/sitzungen'); })}>{tx('br.meetings.deleteDraft')}</button>
      </div>}
      <Failure error={error} />
    </div>
  );
}

/** For everybody who is invited, stand-ins and guests included. */
function OwnReply({ m }: { m: MeetingDetail }) {
  const tx = useText();
  const p = m.participants?.find((x) => x.own && x.invitation !== 'none');
  if (!p) return null;
  const said = p.reply === 'yes' ? tx('br.meetings.youCome') : p.reply === 'no' ? tx('br.meetings.youDont', { why: tx(`br.meetings.away.${p.replyReason ?? 'other'}`) }) : tx('br.meetings.youOpen');
  return (
    <section className="eigene" aria-labelledby="own-reply">
      <h2 id="own-reply">{tx('br.meetings.ownReply')}</h2>
      {p.role === 'stand_in' && <p>{tx('br.meetings.youStandIn', { name: m.participants!.find((x) => x.id === p.standsFor)?.name ?? '' })}</p>}
      <p role="status">{said}</p>
      <div className="actions-row"><Opens label={tx(p.reply ? 'br.meetings.changeReply' : 'br.meetings.giveReply')}>{(close) => <ReplyForm path={`/meetings/${m.id}/reply`} p={p} onClose={close} />}</Opens></div>
    </section>
  );
}

interface Answer { sent: number; byHand: number; failed: number; supplement: boolean }

/** What is still missing, then the one filled button. Gaps are named and do not stop it. */
function Invitation({ m, checks, chair, canWrite }: { m: MeetingDetail; checks?: CheckList; chair: boolean; canWrite: boolean }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const told = useAct();
  const [answer, setAnswer] = useState<Answer>();
  const [paper, setPaper] = useState<string[]>([]);
  const waiting = m.participants?.filter((p) => (p.invitation === 'none' || p.invitation === 'failed') && !(p.role === 'stand_in' && p.reply === 'no')) ?? [];
  const news = m.items.filter((i) => !i.announced && !i.dropped);
  const missing = checks?.gaps.some((g) => g.key === 'member_not_invited');
  const due = !m.invitedAt || news.length > 0 || waiting.length > 0 || missing;
  const n = checks?.gaps.length ?? 0;
  const label = m.invitedAt ? 'br.meetings.sendSupplement' : n === 0 ? 'br.meetings.send' : n === 1 ? 'br.meetings.sendGap' : 'br.meetings.sendGaps';
  async function send() {
    const r = await act(() => api<Answer>(`/meetings/${m.id}/invitation`, { method: 'POST', body: { byHand: paper } }));
    if (r) setAnswer(r);
  }
  async function tell(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await told.act(() => api(`/meetings/${m.id}`, { method: 'PATCH', ifMatch: m.version, body: { employerToldOn: f.get('employerToldOn') || null, ...(m.remoteAllowed && { remoteObjections: Number(f.get('remoteObjections') || 0) }) } }));
  }
  return (
    <section aria-labelledby="invitation">
      <h2 id="invitation">{tx('br.meetings.invitation')}</h2>
      {!checks ? <div className="skeleton" style={{ height: 72 }} /> : checks.complete ? <p>{tx('br.meetings.complete')}</p> : (
        <>
          <p>{n === 1 ? tx('br.meetings.gap') : tx('br.meetings.gaps', { n })}</p>
          <ul className="luecken">{checks.gaps.map((g, k) => <li key={`${g.key}-${k}`}>{joined(g.text)}</li>)}</ul>
        </>
      )}
      <div role="status">
        {answer && <Sent failed={answer.failed} parts={[tx(answer.supplement ? 'br.meetings.sentSupplement' : 'br.meetings.sent', { n: answer.sent }), answer.byHand > 0 && tx('br.meetings.sentByHand', { n: answer.byHand }), answer.failed > 0 && tx('br.meetings.sentFailed', { n: answer.failed })]} />}
      </div>
      {due && m.state !== 'open' && (chair ? (
        <>
          {!!waiting.length && (
            <details className="papier">
              <summary>{tx('br.meetings.onPaper')}</summary>
              <p className="hint">{tx('br.meetings.onPaperHint')}</p>
              {waiting.map((p) => <label key={p.id} className="check"><input type="checkbox" checked={paper.includes(p.id)} onChange={(e) => setPaper(e.target.checked ? [...paper, p.id] : paper.filter((x) => x !== p.id))} /> {p.name}</label>)}
            </details>
          )}
          <p className="hint">{tx(m.invitedAt ? 'br.meetings.supplementHint' : 'br.meetings.sendHint')}</p>
          <Failure error={error} />
          <div className="actions-row"><button type="button" className="btn btn-primary" aria-busy={busy} disabled={busy || !m.items.length} onClick={() => void send()}>{tx(busy ? 'br.meetings.sending' : label, { n })}</button></div>
        </>
      ) : <p className="hint">{tx('br.meetings.onlyChair')}</p>)}
      {canWrite && (
        <form key={m.version} className="arbeitgeber" onSubmit={(e) => void tell(e)}>
          <Field label={tx('br.meetings.employerToldOn')} name="employerToldOn" type="date" defaultValue={m.employerToldOn ?? undefined} hint={tx('br.meetings.employerHint')} error={told.error?.fieldError('employerToldOn')} />
          {m.remoteAllowed && <Field label={tx('br.meetings.objections')} name="remoteObjections" type="number" min={0} max={99} defaultValue={m.remoteObjections} hint={tx('br.meetings.objectionsHint')} />}
          <Failure error={told.error} />
          <button className="btn" aria-busy={told.busy}>{tx('br.meetings.saveTold')}</button>
        </form>
      )}
    </section>
  );
}

/** Before the invitation a meeting is deleted, afterwards it is cancelled and everybody hears of it. */
function End({ m, chair }: { m: MeetingDetail; chair: boolean }) {
  const tx = useText();
  const navigate = useNavigate();
  const { act, busy, error } = useAct();
  const [again, setAgain] = useState(false);
  const [done, setDone] = useState<{ told: number; failed: number }>();
  if (m.state === 'open') return null;
  if (!m.invitedAt) {
    return (
      <section><Opens danger label={tx('br.meetings.delete')}>{(close) => (
        <div className="inline-form">
          <p>{tx('br.meetings.deleteAsk')}</p>
          <Failure error={error} />
          <div className="actions-row">
            <button type="button" className="btn btn-danger" aria-busy={busy} onClick={() => void act(async () => { await api(`/meetings/${m.id}`, { method: 'DELETE' }); await navigate('/sitzungen'); })}>{tx('br.meetings.deleteYes')}</button>
            <button type="button" className="btn btn-ghost" onClick={close}>{tx('br.meetings.close')}</button>
          </div>
        </div>
      )}</Opens></section>
    );
  }
  if (!chair) return null;
  // Whoever got paper gets no mail about the cancellation either.
  const paper = m.participants?.filter((p) => p.invitation === 'by_hand').map((p) => p.name) ?? [];
  async function cancel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await act(() => api<{ told: number; failed: number; copyId: string | null }>(`/meetings/${m.id}/cancel`, { method: 'POST', body: { reason: f.get('reason'), ...(again && { copyTo: whenOf(f) }) } }));
    if (r?.copyId) void navigate(`/sitzungen/${r.copyId}`);
    else if (r) setDone(r);
  }
  return (
    <section>
      <div role="status">{done && <Sent failed={done.failed} parts={[tx('br.meetings.cancelled', { n: done.told }), done.failed > 0 && tx('br.meetings.sentFailed', { n: done.failed })]} />}</div>
      <Opens danger label={tx('br.meetings.cancel')}>{(close) => (
        <form className="inline-form" onSubmit={(e) => void cancel(e)} aria-label={tx('br.meetings.cancel')}>
          <Field label={tx('br.meetings.cancelReason')} name="reason" required minLength={3} maxLength={300} hint={tx('br.meetings.cancelHint')} error={error?.fieldError('reason')} />
          {!!paper.length && <p className="alert alert-warn">{tx('br.meetings.cancelPaper', { names: paper.join(', ') })}</p>}
          <label className="check"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> {tx('br.meetings.cancelCopy')}</label>
          {again && <><p className="hint">{tx('br.meetings.cancelCopyHint')}</p><WhenFields value={{ startsAt: m.startsAt, place: m.place }} error={error} prefix="copyTo." /></>}
          <Failure error={error} />
          <div className="actions-row">
            <button className="btn btn-danger" aria-busy={busy}>{tx('br.meetings.cancelYes')}</button>
            <button type="button" className="btn btn-ghost" onClick={close}>{tx('br.meetings.close')}</button>
          </div>
        </form>
      )}</Opens>
    </section>
  );
}
