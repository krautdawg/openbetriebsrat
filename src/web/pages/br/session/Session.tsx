import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { Seat, Session, SessionItem } from '../../../../shared/br/session.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText, type Tx } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { Attendance } from './Attendance.tsx';
import { Close, Excerpt, Notes, People, Scan } from './Close.tsx';
import { Item } from './Item.tsx';
import { ResolutionBlock, Suspend } from './Resolution.tsx';
import { counted, isVoter, useSave } from './lib.ts';
import './session.css';

const state = (tx: Tx, i: SessionItem) => {
  const r = i.resolutions.at(-1);
  if (i.dropped) return tx('br.session.dropped');
  if (r) return `${tx(r.adopted ? 'br.session.adopted' : 'br.session.rejected')} ${tx('br.session.numbers', { yes: r.yes!, no: r.no!, abstained: r.abstained!, present: r.present! })}`;
  if (i.text) return tx('br.session.state.text');
  if (!i.admitted) return tx(i.late ? 'br.session.state.late' : i.announced ? 'br.session.state.refused' : 'br.session.state.notAnnounced');
  return tx(i.goal === 'resolution' ? 'br.session.state.open' : 'br.session.state.noVote');
};
const isDone = (i: SessionItem) => i.dropped || i.resolutions.length > 0 || !!i.text;

/** /sitzungen/:id/protokoll: the meeting while it runs, then its minutes. */
export function Minutes({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  const { id = '' } = useParams();
  const { data: s, error } = useQuery({ queryKey: ['session', id], queryFn: () => api<Session>(`/meetings/${id}/minutes`), retry: false });
  const title = s ? tx(s.signature ? 'br.session.title.minutes' : 'br.session.title.session', { day: fmt.day(s.heldOn) }) : tx('br.session.minutes.title');
  useTitle(title);
  if (error) return <div className="page"><PageHead title={title} /><p className="alert alert-error" role="alert">{error instanceof ApiError ? [error.problem.title, error.problem.detail].filter(Boolean).join(' ') : tx('br.session.loadFailed')}</p></div>;
  if (!s) return <div className="page"><div className="skeleton" style={{ width: 280 }} /></div>;
  const canWrite = me.permissions.meetings === 'write', canSign = me.permissions.council === 'write';
  const own = s.attendance.find((a) => a.own && a.present && a.mode === 'remote' && !a.confirmedAt);
  return (
    <div className="page">
      <p className="zurueck"><Link to={`/sitzungen/${s.meetingId}`}><ArrowLeft size={20} aria-hidden />{tx('br.session.back')}</Link></p>
      <PageHead title={title} intro={tx(s.kind === 'extra' ? 'br.session.introExtra' : 'br.session.intro', { time: s.begunAt ?? s.startsAt, place: s.place })} />
      {own && !s.signature && <Confirm s={s} seat={own} />}
      {!s.opened ? <Start s={s} canWrite={canWrite} /> : s.signature || !canWrite ? <Record s={s} canWrite={canWrite} canSign={canSign} /> : <Running s={s} canSign={canSign} />}
    </div>
  );
}

function Start({ s, canWrite }: { s: Session; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { busy, error, save } = useSave(s.meetingId);
  if (s.cancelled) return <p>{tx('br.session.start.cancelled')}</p>;
  if (s.today < s.heldOn) return <p>{tx('br.session.start.later', { day: fmt.day(s.heldOn) })}</p>;
  if (!canWrite) return <p>{tx('br.session.start.notYet')}</p>;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void save(`/meetings/${s.meetingId}/session`, 'POST', { begunAt: String(new FormData(e.currentTarget).get('begunAt')) || undefined });
  }
  return (
    <form className="form council-form" onSubmit={submit}>
      <p>{tx('br.session.start.intro')}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <Field label={tx('br.session.begunAt')} name="begunAt" type="time" defaultValue={s.startsAt} />
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.session.start.open')}</button></div>
    </form>
  );
}

/** Left what the council does now, right the way through the meeting and who is there. */
function Running({ s, canSign }: { s: Session; canSign: boolean }) {
  const tx = useText();
  const next = (after?: string) => { const rest = s.items.slice(s.items.findIndex((i) => i.id === after) + 1); return (rest.find((i) => !isDone(i)) ?? s.items.find((i) => !isDone(i) && i.id !== after))?.id ?? 'close'; };
  const [step, setStep] = useState<string>(() => (s.attendance.some((a) => a.present) ? next() : 'attendance'));
  const item = s.items.find((i) => i.id === step);
  const present = s.attendance.filter((a) => isVoter(a) && a.present);
  const go = (to: string) => { setStep(to); window.scrollTo({ top: 0 }); };
  const entry = (key: string, no: string, title: string, text: string) => (
    <li key={key} aria-current={step === key ? 'step' : undefined}><button type="button" onClick={() => go(key)}><b>{no}</b><span><strong>{title}</strong><small>{text}</small></span></button></li>
  );
  return (
    <div className="laufend">
      <div className="jetzt">
        {step === 'attendance' ? <Attendance s={s} onDone={() => go(next())} /> : item ? <Item key={item.id} s={s} i={item} canSuspend={canSign} onNext={() => go(next(item.id))} /> : <Close s={s} canSign={canSign} />}
      </div>
      <div className="seitlich">
        <nav aria-label={tx('br.session.agenda')}><h2>{tx('br.session.agenda')}</h2>
          <ol className="ablauf">
            {entry('attendance', '', tx('br.session.attendance.title'), counted(tx, 'present', present.length, { seats: s.seats }))}
            {s.items.map((i) => entry(i.id, String(i.position), i.title, state(tx, i)))}
            {entry('close', '', tx('br.session.minutes.title'), s.gaps.length ? counted(tx, 'gapCount', s.gaps.length) : tx(s.print?.current ? 'br.session.state.printed' : 'br.session.state.ready'))}
          </ol>
        </nav>
        {item && !item.restricted && (
          <section><h2>{tx('br.session.whoVotes')}</h2>
            <p>{item.voterIds.map((v) => s.attendance.find((a) => a.participantId === v)?.name).filter(Boolean).join(', ') || tx('br.session.whoVotesNobody')}</p>
            {s.attendance.filter((a) => a.standsFor && item.voterIds.includes(a.participantId)).map((a) => <p key={a.participantId}>{tx('br.session.standsForLine', { name: a.name, member: a.standsFor! })}</p>)}
          </section>
        )}
      </div>
    </div>
  );
}

/** The minutes to read: for members while they are written, and for everybody once they are signed. */
function Record({ s, canWrite, canSign }: { s: Session; canWrite: boolean; canSign: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const name = (id: string | null) => s.writers.find((w) => w.mandateId === id)?.name ?? s.attendance.find((a) => a.mandateId === id)?.name;
  const facts: [string, string | null | undefined][] = [
    [tx('br.session.times'), s.begunAt && (s.endedAt ? tx('br.session.fromTo', { from: s.begunAt, to: s.endedAt }) : tx('br.session.since', { from: s.begunAt }))], [tx('br.session.leader'), name(s.leaderMandateId)], [tx('br.session.writer'), name(s.writerMandateId)], [tx('br.session.general'), s.general],
    ...(s.signature ? [[tx('br.session.signed'), tx('br.session.signedBy', { day: fmt.day(s.signature.on), first: name(s.signature.chairId) ?? '', second: name(s.signature.secondId) ?? '' })], [tx('br.session.sign.place'), s.signature.originalPlace]] as [string, string][] : []),
  ];
  return (
    <div className="niederschrift">
      {s.signature ? <p>{tx('br.session.signedIntro')}</p> : <p className="alert alert-warn">{tx('br.session.unsigned')}</p>}
      <dl className="facts">{facts.filter((f) => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {s.items.map((i) => (
        <section key={i.id} className="punkt" aria-labelledby={i.id}>
          <h2 id={i.id}>{tx('br.session.item', { n: i.position })}: {i.title}</h2>
          {i.restricted && <p className="muted">{tx('br.session.restricted')}</p>}
          {i.dropped && <p>{tx('br.session.dropped')}</p>}
          {(!i.announced || i.late || i.admission) && <p>{tx(i.addedOn ? (i.late ? 'br.session.state.late' : 'br.session.state.added') : 'br.session.state.notAnnounced')}{i.admission && `. ${tx('br.session.admission.stored', { ...i.admission })}`}</p>}
          {i.affectedNote && <p>{tx('br.session.affected.note', { note: i.affectedNote })}</p>}
          {i.text && <p className="text">{i.text}</p>}
          {i.resolutions.map((r) => <ResolutionBlock key={r.id} r={r} actions={canSign && r.adopted && !r.suspension && !r.confirmsId ? <Suspend r={r} meetingId={s.meetingId} today={s.today} /> : undefined} />)}
          {!i.dropped && !i.text && !i.resolutions.length && <p className="muted">{state(tx, i)}</p>}
        </section>
      ))}
      <section className="section" aria-labelledby="people"><h2 id="people">{tx('br.session.attendance.title')}</h2><People s={s} /></section>
      {s.signature && <Scan s={s} canWrite={canWrite} />}
      <Notes s={s} canWrite={canWrite} />
      {canWrite && <Excerpt s={s} />}
    </div>
  );
}

/** A member who took part by video says so in their own words. It stays as it is and is attached to the minutes (§ 34 (1) sentence 4). */
function Confirm({ s, seat }: { s: Session; seat: Seat }) {
  const tx = useText();
  const fmt = useFormat();
  const { busy, error, run } = useSave(s.meetingId);
  const [text, setText] = useState(() => tx('br.session.confirm.proposal', { name: seat.name, day: fmt.day(s.heldOn) }));
  const id = useId();
  return (
    <form className="form bestaetigen" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/meetings/${s.meetingId}/confirmation`, { method: 'PUT', body: { text } })); }}>
      <div><h2>{tx('br.session.confirm.title')}</h2><p>{tx('br.session.confirm.intro')}</p></div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="field"><label htmlFor={id}>{tx('br.session.confirm.text')}</label><textarea id={id} className="textarea" rows={2} minLength={10} maxLength={500} required value={text} onChange={(e) => setText(e.target.value)} /></div>
      <div className="actions-row"><button className="btn" aria-busy={busy} disabled={busy}>{tx('br.session.confirm.save')}</button></div>
    </form>
  );
}
