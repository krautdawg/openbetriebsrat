import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { CaseDetail, Reply } from '../../../../shared/br/cases.ts';
import { type ClosedAs, CLOSED_AS } from '../../../../shared/br/common.ts';
import type { MeetingRow } from '../../../../shared/br/meetings.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { usable } from './ReplyForm.tsx';
import { ProofForm } from '../shared/ProofForm.tsx';
import { Choice, Failed, Pick } from './parts.tsx';
import { caseKey, read, useSave } from './save.ts';

/** Puts the case on an agenda: a meeting that is planned already, or a new extraordinary one. */
export function AgendaForm({ c, onSaved }: { c: CaseDetail; onSaved?: () => void }) {
  const tx = useText();
  const { day } = useFormat();
  const { save, busy, error, at } = useSave(c.id);
  const { data } = useQuery({ queryKey: ['meetings', { from: c.today }], queryFn: () => api<{ items: MeetingRow[] }>(`/meetings?from=${c.today}&limit=50`), retry: false });
  const meetings = data?.items.filter((m) => !['signed', 'cancelled'].includes(m.state)) ?? [];
  const target = c.periods.filter((p) => !p.answeredOn).map((p) => p.targetOn).filter((d) => d !== null).sort()[0];
  const useful = meetings.find((m) => !target || m.heldOn <= target);
  const [chosen, setChosen] = useState<string>();
  const [newDay, setNewDay] = useState('');
  const pick = chosen ?? useful?.id ?? 'new';
  const heldOn = pick === 'new' ? newDay : meetings.find((m) => m.id === pick)?.heldOn;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { heldOn: on, startsAt, place } = read(form);
    if (await save(() => api(`/cases/${c.id}/agenda`, { method: 'POST', body: pick === 'new' ? { meeting: { heldOn: on ?? '', startsAt: startsAt ?? '', place: place ?? '' } } : { meetingId: pick } }), form)) onSaved?.();
  }
  return (
    <form className="form" onSubmit={submit} noValidate aria-label={tx('br.cases.agenda.submit')}>
      {target && target >= c.today && <p><b>{tx('br.cases.agenda.useful', { day: day(target) })}</b></p>}
      <Failed error={error} fields={['meeting.heldOn', 'meeting.startsAt', 'meeting.place']} />
      {meetings.length > 0 && (
        <Pick label={tx('br.cases.agenda.which')} value={pick} onChange={(e) => setChosen(e.target.value)}>
          {meetings.map((m) => <option key={m.id} value={m.id}>{`${day(m.heldOn)}, ${m.startsAt.slice(0, 5)}, ${m.place}`}</option>)}
          <option value="new">{tx('br.cases.agenda.extra')}</option>
        </Pick>
      )}
      {pick === 'new' && (
        <fieldset className="form gruppe">
          <legend>{tx('br.cases.agenda.extra')}</legend>
          <div className="form-row">
            <Field label={tx('br.cases.agenda.day')} name="heldOn" type="date" min={c.today} value={newDay} onChange={(e) => setNewDay(e.target.value)} error={at('meeting.heldOn') ?? at('heldOn')} />
            <Field label={tx('br.cases.agenda.time')} name="startsAt" type="time" error={at('meeting.startsAt') ?? at('startsAt')} />
          </div>
          <Field label={tx('br.cases.agenda.place')} name="place" maxLength={200} error={at('meeting.place') ?? at('place')} />
        </fieldset>
      )}
      {target && heldOn && heldOn > target && <p className="alert alert-warn" role="status">{tx('br.cases.agenda.after')}</p>}
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.cases.agenda.submit')}</button></div>
    </form>
  );
}

/** There is an agenda item but no vote on it yet, or the last motion failed, or there is no item at all. */
export function VoteStep({ c, onOther }: { c: CaseDetail; onOther: () => void }) {
  const tx = useText();
  const { day } = useFormat();
  if (!c.meeting || c.nextStep === 'put_on_agenda') {
    return (
      <div>
        <h2>{tx('br.cases.agenda.title')}</h2>
        {c.resolutions.at(-1)?.adopted === false && <p>{tx('br.cases.agenda.rejected')}</p>}
        {c.nextStep === 'dispute_urgency' && <p><b>{tx('br.cases.urgent')}</b> {tx('br.cases.agenda.urgent')}</p>}
        <p>{tx('br.cases.agenda.text')}</p>
        <AgendaForm c={c} />
      </div>
    );
  }
  return (
    <div>
      <h2>{tx('br.cases.vote.title')}</h2>
      {c.nextStep === 'dispute_urgency' && <p><b>{tx('br.cases.urgent')}</b> {tx('br.cases.agenda.urgent')}</p>}
      <p>{tx('br.cases.vote.text', { day: day(c.meeting.heldOn) })}</p>
      <div className="actions-row">
        <Link className="btn btn-primary" to={`/sitzungen/${c.meeting.id}/protokoll`}>{tx('br.cases.vote.open')}</Link>
        <button className="btn btn-ghost" onClick={onOther}>{tx('br.cases.vote.other')}</button>
      </div>
    </div>
  );
}

export const LetterLink = ({ r }: { r: Reply }) => { const tx = useText(); return <a className="btn" href={`/api/v1/replies/${r.id}/letter.pdf`} target="_blank" rel="noreferrer">{tx('br.cases.letter.open')}</a>; };

/** Print, sign, hand over, and enter when it arrived. */
export function DeliveryStep({ c, r, onSaved }: { c: CaseDetail; r: Reply; onSaved?: () => void }) {
  const tx = useText();
  const qc = useQueryClient();
  return (
    <>
      <p><b>{tx(`br.cases.reply.k.${r.kind}`)}{r.covers !== 'all' && ` (${tx(`br.cases.period.${r.covers}`)})`}{r.addressedTo && `, ${tx('br.cases.letter.toAuthority', { to: r.addressedTo })}`}</b></p>
      <p>{tx(r.addressedTo ? 'br.cases.letter.authority' : 'br.cases.letter.text')}</p>
      <div className="actions-row"><LetterLink r={r} /></div>
      <ProofForm today={c.today} toAuthority={!!r.addressedTo} onSubmit={async (body) => {
        try {
          await api(`/replies/${r.id}/delivery`, { method: 'PUT', ifMatch: r.version, body });
          onSaved?.();
        } finally {
          await qc.invalidateQueries({ queryKey: caseKey(c.id) });
          void qc.invalidateQueries({ queryKey: ['cases'] });
        }
      }} />
    </>
  );
}

/** One sentence why: a letter declared void, a case opened again. */
export function ReasonForm({ caseId, path, text, label, submit: verb, onSaved }: { caseId: string; path: string; text: string; label: string; submit: string; onSaved: () => void }) {
  const { save, busy, error, at } = useSave(caseId);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await save(() => api(path, { method: 'POST', body: { reason: read(form).reason ?? '' } }), form)) onSaved();
  }
  return (
    <form className="form" onSubmit={submit} noValidate>
      <p>{text}</p>
      <Failed error={error} fields={['reason']} />
      <Field label={label} name="reason" maxLength={300} error={at('reason')} />
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{verb}</button></div>
    </form>
  );
}

export function CloseForm({ c, onSaved }: { c: CaseDetail; onSaved?: () => void }) {
  const tx = useText();
  const { save, busy, error, at } = useSave(c.id);
  const open = c.periods.filter((p) => !p.answeredOn);
  // Only what the server would accept (POST /cases/:id/close).
  const ways = CLOSED_AS.filter((w) => (w === 'answered' ? !open.length : w === 'passed' ? open.length > 0 && open.every((p) => p.state === 'passed')
    : w === 'withdrawn' || !c.periods.length || (open.length > 0 && (usable(c).length > 0 || open.every((p) => p.state === 'passed')))));
  const [as, setAs] = useState<ClosedAs>(ways[0]!);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await save(() => api<CaseDetail>(`/cases/${c.id}/close`, { method: 'POST', body: { as, reason: read(form).reason ?? undefined } }), form)) onSaved?.();
  }
  return (
    <form className="form" onSubmit={submit} noValidate aria-label={tx('br.cases.close.title')}>
      <p>{tx('br.cases.close.text')}</p>
      <Failed error={error} fields={['reason']} />
      <Choice legend={tx('br.cases.close.how')} name="as" value={as} onChange={(v) => setAs(v as ClosedAs)} options={ways.map((v) => ({ v, o: tx(`br.cases.close.as.${v}`), d: tx(`br.cases.close.d.${v}`) }))} />
      {(as !== 'answered' || c.urgencyOpen) && <Field label={tx(as === 'answered' ? 'br.cases.close.urgent' : 'br.cases.close.reason')} name="reason" maxLength={500} error={at('reason')} />}
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.cases.close.submit')}</button></div>
    </form>
  );
}
