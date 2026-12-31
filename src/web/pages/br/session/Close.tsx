import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Session } from '../../../../shared/br/session.ts';
import { MINUTES_NOTE_KINDS } from '../../../../shared/br/common.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { isVoter, printMinutes, roleOf, useSave } from './lib.ts';

/** Times, who led, what is missing, the print, and the note that the paper is signed. */
export function Close({ s, canSign }: { s: Session; canSign: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const printed = s.print;
  return (
    <>
      <h2>{tx('br.session.minutes.title')}</h2>
      {s.gaps.length > 0 ? (
        <div><p>{tx('br.session.gaps.intro')}</p><ul className="fehlt">{s.gaps.map((g) => <li key={g}>{tx(`br.session.gap.${g}`)}</li>)}</ul></div>
      ) : <p>{tx('br.session.gaps.none')}</p>}
      <Head s={s} />
      <Confirmations s={s} />
      <section className="section" aria-labelledby="print">
        <h2 id="print">{tx('br.session.print.title')}</h2>
        <p>{tx('br.session.print.intro')}</p>
        {printed && <p>{tx('br.session.print.last', { no: printed.no, at: fmt.dateTime(printed.at), fingerprint: printed.fingerprint })}</p>}
        {printed && !printed.current && <p className="alert alert-warn">{tx('br.session.print.outdated')}</p>}
        {s.whole ? <Print s={s} /> : <p className="muted">{tx('br.session.print.closed')}</p>}
      </section>
      {canSign && printed?.current && (s.gaps.some((g) => g === 'attendance' || g === 'confirmation') ? <p className="alert alert-warn">{tx('br.session.sign.incomplete')}</p> : <Sign s={s} />)}
      <Excerpt s={s} />
      <Notes s={s} canWrite />
    </>
  );
}

function Head({ s }: { s: Session }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const id = useId();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void save(`/meetings/${s.meetingId}/minutes`, 'PATCH', { begunAt: f.begunAt || null, endedAt: f.endedAt || null, leaderMandateId: f.leader || null, writerMandateId: f.writer || null, ...(s.whole && { general: f.general }) }, s.version);
  }
  const who = (name: 'leader' | 'writer', value: string | null, people: { mandateId: string | null; name: string }[]) => (
    <div className="field"><label htmlFor={`${id}-${name}`}>{tx(`br.session.${name}`)}</label>
      <select id={`${id}-${name}`} name={name} className="select" defaultValue={value ?? ''}><option value="">{tx('br.session.nobody')}</option>{people.map((p) => <option key={p.mandateId} value={p.mandateId!}>{p.name}</option>)}</select>
    </div>
  );
  return (
    <form className="form" onSubmit={submit}>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="form-row"><Field label={tx('br.session.begunAt')} name="begunAt" type="time" defaultValue={s.begunAt ?? ''} /><Field label={tx('br.session.endedAt')} name="endedAt" type="time" defaultValue={s.endedAt ?? ''} /></div>
      <div className="form-row">{who('leader', s.leaderMandateId, s.attendance.filter((a) => isVoter(a) && a.present !== false))}{who('writer', s.writerMandateId, s.writers)}</div>
      {s.whole ? <div className="field"><label htmlFor={`${id}-general`}>{tx('br.session.general')}</label><textarea id={`${id}-general`} name="general" className="textarea" rows={3} defaultValue={s.general ?? ''} /></div> : <p className="muted">{tx('br.session.textsClosed')}</p>}
      <div className="actions-row"><button className="btn" aria-busy={busy} disabled={busy}>{tx('br.session.head.save')}</button></div>
    </form>
  );
}

/** Somebody took part by video and sent their confirmation another way: the office enters it word for word. */
function Confirmations({ s }: { s: Session }) {
  const tx = useText();
  const { busy, error, run } = useSave(s.meetingId);
  const id = useId();
  return s.attendance.filter((a) => isVoter(a) && a.mode === 'remote' && !a.confirmedAt && !a.own).map((a) => (
    <details key={a.participantId} className="mehr"><summary>{tx('br.session.confirm.enter', { name: a.name })}</summary>
      <form className="form" onSubmit={(e) => { e.preventDefault(); const text = String(new FormData(e.currentTarget).get('text')); void run(() => api(`/meetings/${s.meetingId}/confirmation`, { method: 'PUT', body: { text, participantId: a.participantId } })); }}>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="field"><label htmlFor={`${id}-${a.participantId}`}>{tx('br.session.confirm.sent')}</label><textarea id={`${id}-${a.participantId}`} name="text" className="textarea" rows={2} minLength={10} maxLength={500} required /><span className="hint">{tx('br.session.confirm.sentHint')}</span></div>
        <div className="actions-row"><button className="btn" aria-busy={busy} disabled={busy}>{tx('br.session.confirm.enterSave')}</button></div>
      </form>
    </details>
  ));
}

function Print({ s }: { s: Session }) {
  const tx = useText();
  const { busy, error, run } = useSave(s.meetingId);
  // One filled button per screen: printing while there is no current print, the signature note afterwards.
  return (
    <>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="actions-row"><button type="button" className={`btn${s.print?.current ? '' : ' btn-primary'}`} aria-busy={busy} disabled={busy} onClick={() => void run(() => printMinutes(s.meetingId))}>{tx(s.print ? 'br.session.print.again' : 'br.session.print.do')}</button></div>
    </>
  );
}

function Sign({ s }: { s: Session }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const id = useId();
  const leader = s.attendance.find((a) => a.mandateId === s.leaderMandateId && a.present);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void save(`/meetings/${s.meetingId}/minutes/signature`, 'PUT', { signedOn: f.signedOn, chairId: leader!.mandateId, secondId: f.secondId, originalPlace: f.originalPlace }, s.version);
  }
  return (
    <section className="section" aria-labelledby="sign">
      <h2 id="sign">{tx('br.session.sign.title')}</h2>
      <p>{tx('br.session.sign.intro')}</p>
      {!leader ? <p className="alert alert-warn">{tx('br.session.sign.noLeader')}</p> : (
        <form className="form" onSubmit={submit}>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <Field label={tx('br.session.sign.on')} name="signedOn" type="date" min={s.heldOn} max={s.today} defaultValue={s.today} required />
          <div className="form-row">
            <Field label={tx('br.session.sign.first')} value={leader.name} readOnly />
            <div className="field"><label htmlFor={id}>{tx('br.session.sign.second')}</label>
              <select id={id} name="secondId" className="select" required defaultValue=""><option value="" disabled>{tx('br.session.sign.choose')}</option>{s.attendance.filter((a) => isVoter(a) && a.present && a.mandateId !== leader.mandateId).map((a) => <option key={a.participantId} value={a.mandateId!}>{a.name}</option>)}</select>
            </div>
          </div>
          <Field label={tx('br.session.sign.place')} name="originalPlace" minLength={2} maxLength={200} required hint={tx('br.session.sign.placeHint')} />
          <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.session.sign.save')}</button></div>
        </form>
      )}
    </section>
  );
}

/** § 34 (2): the employer or the union get the part of the minutes on the items they attended. */
export function Excerpt({ s }: { s: Session }) {
  const tx = useText();
  const [ids, setIds] = useState<string[]>([]);
  const items = s.items.filter((i) => !i.restricted);
  if (!items.length) return null;
  return (
    <details className="mehr"><summary>{tx('br.session.excerpt.title')}</summary>
      <p>{tx('br.session.excerpt.intro')}</p>
      <div className="check-list">{items.map((i) => <label key={i.id} className="check"><input type="checkbox" checked={ids.includes(i.id)} onChange={(e) => setIds(e.target.checked ? [...ids, i.id] : ids.filter((x) => x !== i.id))} />{tx('br.session.item', { n: i.position })}: {i.title}</label>)}</div>
      {ids.length > 0 && <div className="actions-row"><a className="btn" href={`/api/v1/meetings/${s.meetingId}/minutes/excerpt.pdf?itemIds=${ids.join(',')}`} target="_blank" rel="noreferrer">{tx('br.session.excerpt.open')}</a></div>}
    </details>
  );
}

/** Objections and addenda stand beside the minutes, before and after the signatures, and are never worked in. */
export function Notes({ s, canWrite }: { s: Session; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { busy, error, save } = useSave(s.meetingId);
  const [open, setOpen] = useState(false);
  const id = useId();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (await save(`/meetings/${s.meetingId}/minutes/notes`, 'POST', Object.fromEntries(new FormData(e.currentTarget)))) setOpen(false);
  }
  return (
    <section className="section" aria-labelledby="notes">
      <h2 id="notes">{tx('br.session.notes.title')}</h2>
      {s.notes.length === 0 && <p className="muted">{tx('br.session.notes.none')}</p>}
      {s.notes.map((n) => <article key={n.id} className="beschluss"><p className="nr">{tx(`br.session.note.${n.kind}`)}, {n.raisedBy}, {fmt.day(n.raisedOn)}</p>{n.text === null ? <p className="muted">{tx('br.session.textsClosed')}</p> : <blockquote>{n.text}</blockquote>}</article>)}
      {canWrite && <div className="actions-row"><button type="button" className="btn" onClick={() => setOpen(true)}>{tx('br.session.notes.add')}</button></div>}
      <Sheet title={tx('br.session.notes.add')} open={open} onClose={() => setOpen(false)}>
        {open && (
          <form className="form" onSubmit={submit}>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <fieldset className="choice"><legend>{tx('br.session.notes.kind')}</legend>{MINUTES_NOTE_KINDS.map((k) => <label key={k}><input type="radio" name="kind" value={k} required /><span className="o">{tx(`br.session.note.${k}`)}</span><span className="d">{tx(`br.session.note.${k}Hint`)}</span></label>)}</fieldset>
            <div className="form-row"><Field label={tx('br.session.notes.by')} name="raisedBy" minLength={2} maxLength={160} required /><Field label={tx('br.session.notes.on')} name="raisedOn" type="date" min={s.heldOn} max={s.today} defaultValue={s.today} required /></div>
            <div className="field"><label htmlFor={id}>{tx('br.session.notes.text')}</label><textarea id={id} name="text" className="textarea" rows={6} minLength={3} required /></div>
            <p className="muted">{tx('br.session.notes.fixed')}</p>
            <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.session.notes.save')}</button></div>
          </form>
        )}
      </Sheet>
    </section>
  );
}

export function Scan({ s, canWrite }: { s: Session; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const { busy, error, run } = useSave(s.meetingId);
  const id = useId();
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget, file = input.files?.[0];
    if (file) await run(() => uploadFile(`/meetings/${s.meetingId}/minutes/files`, file, {}));
    input.value = '';
  }
  if (!s.whole) return null;
  return (
    <section className="section" aria-labelledby="scan">
      <h2 id="scan">{tx('br.session.scan.title')}</h2>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {s.scan.length === 0 && <p className="muted">{tx('br.session.scan.none')}</p>}
      <ul className="scans">{s.scan.map((f) => <li key={f.id}><a href={`/api/v1/meetings/${s.meetingId}/minutes/files/${f.id}`} target="_blank" rel="noreferrer">{f.fileName}</a> <span className="muted">{fmt.bytes(f.sizeBytes)}, {fmt.date(f.createdAt)}</span></li>)}</ul>
      {canWrite && <div className="field"><label htmlFor={id}>{tx('br.session.scan.add')}</label><input id={id} type="file" className="input input-file" accept="application/pdf,image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => void upload(e)} /></div>}
    </section>
  );
}

/** Everybody who was there, to read. */
export function People({ s }: { s: Session }) {
  const tx = useText();
  const at = (id: string | null) => s.items.find((i) => i.id === id)?.position;
  return (
    <ul className="mitstimmen">
      {s.attendance.filter((a) => a.present !== false || isVoter(a)).map((a) => (
        <li key={a.participantId}><b>{a.name}</b> <span>{[roleOf(tx, a), a.present === null ? tx('br.session.attendance.unknown') : tx(`br.session.attendance.${a.present ? a.mode! : 'away'}`), a.onlyItemId && tx('br.session.onlyItem', { n: at(a.onlyItemId) ?? '' }), a.fromItemId && tx('br.session.attendance.fromItem', { n: at(a.fromItemId) ?? '' }), a.untilItemId && tx('br.session.attendance.untilItem', { n: at(a.untilItemId) ?? '' }), a.mode === 'remote' && isVoter(a) && tx(a.confirmedAt ? 'br.session.confirm.done' : 'br.session.confirm.open')].filter(Boolean).join(', ')}</span></li>
      ))}
    </ul>
  );
}
