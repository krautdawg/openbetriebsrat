import { useId, useState, type FormEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Link } from 'react-router';
import type { Resolution, Session, SessionItem } from '../../../../shared/br/session.ts';
import { resultOf } from '../../../../shared/br/votes.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { AnswerWord } from '../shared/AnswerWord.tsx';
import { PeriodState } from '../shared/PeriodState.tsx';
import { ResolutionBlock, Suspend } from './Resolution.tsx';
import { counted, isVoter, useSave } from './lib.ts';

function Count({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const tx = useText();
  const id = useId();
  return (
    <div className="field zaehler">
      <label htmlFor={id}>{label}</label>
      <div>
        <button type="button" className="btn" aria-label={tx('br.session.count.less', { label })} disabled={value === 0} onClick={() => onChange(value - 1)}><Minus size={20} aria-hidden /></button>
        <input id={id} className="input" inputMode="numeric" autoComplete="off" value={value} onFocus={(e) => e.target.select()} onChange={(e) => onChange(Math.min(999, Number(e.target.value.replace(/\D/g, ''))))} />
        <button type="button" className="btn" aria-label={tx('br.session.count.more', { label })} onClick={() => onChange(value + 1)}><Plus size={20} aria-hidden /></button>
      </div>
    </div>
  );
}

/** Numbers and wording of one vote, new or corrected. The result while typing is a preview; the stored one comes from the database. */
function VoteForm({ s, i, edit, onDone }: { s: Session; i: SessionItem; edit?: Resolution; onDone: () => void }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const [wording, setWording] = useState(edit?.wording ?? i.proposal ?? '');
  const [v, setV] = useState({ yes: edit?.yes ?? 0, no: edit?.no ?? 0, abstained: edit?.abstained ?? 0 });
  const [jav, setJav] = useState(edit?.jav ?? { present: s.attendance.filter((a) => a.role === 'jav' && a.present).length, yes: 0, no: 0, abstained: 0 });
  const [fewer, setFewer] = useState(!!edit && edit.yes! + edit.no! + edit.abstained! < i.voters);
  const [again, setAgain] = useState('');
  const [agrees, setAgrees] = useState(false);
  const early = !!i.again.find((r) => r.id === again)?.needsAgreement;
  const wordingId = useId();
  const { outcome, took, needed } = resultOf({ base: s.base, present: i.voters, majority: i.majority, ...v, ...(i.javVotes && { jav }) });
  const missing = i.voters - took, javHere = s.attendance.filter((a) => a.role === 'jav' && a.present && !i.absences.some((x) => x.participantId === a.participantId)).length;
  const javOff = i.javVotes && (jav.present > javHere ? 'notListed' : jav.yes + jav.no + jav.abstained > jav.present && 'tooMany');
  const locked = missing < 0 || (missing > 0 && !fewer) || outcome === 'no_quorum' || !!javOff || (early && !agrees);
  const all = i.voters + (i.javVotes ? jav.present : 0), yes = v.yes + (i.javVotes ? jav.yes : 0);
  const headline = missing < 0 ? counted(tx, 'tooMany', -missing) : missing > 0 && !fewer ? counted(tx, 'missing', missing) : javOff ? tx(`br.session.jav.${javOff}`) : outcome === 'no_quorum' ? tx('br.session.noQuorum') : tx(outcome === 'adopted' ? 'br.session.live.adopted' : 'br.session.live.rejected', { yes, all });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = { wording, ...v, ...(i.javVotes && { jav }), ...(again && { confirmsId: again, ...(early && { bodyAgrees: agrees }) }) };
    if (await (edit ? save(`/resolutions/${edit.id}`, 'PATCH', body, edit.version!) : save(`/agenda-items/${i.id}/resolutions`, 'POST', body))) onDone();
  }
  return (
    <form className="form" onSubmit={submit}>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="field"><label htmlFor={wordingId}>{tx('br.session.wording')}</label><textarea id={wordingId} className="textarea" rows={4} minLength={3} required value={wording} onChange={(e) => setWording(e.target.value)} />{i.case && <span className="hint">{tx('br.session.wordingHint')}</span>}</div>
      {i.again.length > 0 && !edit && (
        <div className="field"><label htmlFor={`${wordingId}-again`}>{tx('br.session.again.label')}</label>
          <select id={`${wordingId}-again`} className="select" value={again} onChange={(e) => setAgain(e.target.value)}>
            <option value="">{tx('br.session.again.none')}</option>
            {i.again.map((r) => <option key={r.id} value={r.id}>{tx('br.session.again.of', { number: r.number })}</option>)}
          </select>
          {early && <label className="check"><input type="checkbox" checked={agrees} onChange={(e) => setAgrees(e.target.checked)} />{tx('br.session.again.agrees')}</label>}
        </div>
      )}
      <div className="zaehl">{(['yes', 'no', 'abstained'] as const).map((k) => <Count key={k} label={tx(`br.session.${k}`)} value={v[k]} onChange={(n) => setV({ ...v, [k]: n })} />)}</div>
      {i.javVotes && (
        <fieldset className="jav"><legend>{tx('br.session.jav.title')}</legend>
          <div className="zaehl">{(['present', 'yes', 'no', 'abstained'] as const).map((k) => <Count key={k} label={tx(`br.session.${k}`)} value={jav[k]} onChange={(n) => setJav({ ...jav, [k]: n })} />)}</div>
        </fieldset>
      )}
      {(missing > 0 || fewer) && took > 0 && <label className="check"><input type="checkbox" checked={fewer} onChange={(e) => setFewer(e.target.checked)} />{tx('br.session.fewer')}</label>}
      <div role="status" className="ergebnis"><h3>{headline}</h3><p>{tx(`br.session.needed.${i.majority}`, { needed })} {tx('br.session.abstention')}</p></div>
      <div className="actions-row">
        <button className="btn btn-primary" aria-busy={busy} disabled={busy || locked}>{tx(edit ? 'br.session.correct.save' : 'br.session.record')}</button>
        {(edit || i.resolutions.length > 0) && <button type="button" className="btn" onClick={onDone}>{tx('br.session.cancel')}</button>}
      </div>
    </form>
  );
}

/** An item that was not in the invitation, or came too late: everybody who is there has to agree first. */
function Admission({ s, i }: { s: Session; i: SessionItem }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const [yes, setYes] = useState(i.admission?.yes ?? 0);
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(`/agenda-items/${i.id}/admission`, 'PUT', { yes, present: i.voters }, i.version); }}>
      <div><h3>{tx('br.session.admission.title')}</h3><p>{tx(i.late ? 'br.session.admission.introLate' : i.announced ? 'br.session.admission.introDoubt' : 'br.session.admission.intro')}</p></div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="zaehl"><Count label={tx('br.session.admission.yes')} value={yes} onChange={(n) => setYes(Math.min(n, i.voters))} /></div>
      <div role="status" className="ergebnis"><h3>{tx(yes === i.voters && i.quorum ? 'br.session.admission.open' : 'br.session.admission.closed', { yes, present: i.voters })}</h3><p>{tx(i.admission ? 'br.session.admission.stored' : 'br.session.admission.rule', { yes: i.admission?.yes ?? 0, present: i.admission?.present ?? 0 })}</p></div>
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy || !i.quorum}>{tx('br.session.admission.save')}</button></div>
    </form>
  );
}

function ItemText({ s, i, primary }: { s: Session; i: SessionItem; primary: boolean }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const [value, setValue] = useState(i.text ?? '');
  const id = useId();
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(`/agenda-items/${i.id}/result`, 'PUT', { text: value }, i.version); }}>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!i.restricted && <div className="field"><label htmlFor={id}>{tx('br.session.text.label')}</label><textarea id={id} className="textarea" rows={3} value={value} onChange={(e) => setValue(e.target.value)} /></div>}
      <div className="actions-row">
        {!i.restricted && <button className={`btn${primary ? ' btn-primary' : ''}`} aria-busy={busy} disabled={busy || value.trim() === (i.text ?? '')}>{tx('br.session.text.save')}</button>}
        {!i.resolutions.length && <button type="button" className="btn" disabled={busy} onClick={() => void save(`/agenda-items/${i.id}/result`, 'PUT', { dropped: !i.dropped }, i.version)}>{tx(i.dropped ? 'br.session.restore' : 'br.session.drop')}</button>}
      </div>
    </form>
  );
}

function Affected({ s, i }: { s: Session; i: SessionItem }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  // The person of the case never votes on it, so there is nothing to choose.
  const own = s.attendance.filter((a) => a.present && i.ownCaseIds.includes(a.participantId));
  const [ids, setIds] = useState(() => [...new Set([...i.absences.filter((a) => a.reason === 'affected').map((a) => a.participantId), ...own.map((a) => a.participantId)])]);
  const noteId = useId();
  // The case names them: taking part all the same needs a reason in the minutes.
  const named = s.attendance.filter((a) => a.present && i.affectedIds.includes(a.participantId) && !ids.includes(a.participantId));
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(`/agenda-items/${i.id}/absences`, 'PUT', { absences: [...i.absences.filter((a) => a.reason !== 'affected' && !ids.includes(a.participantId)), ...ids.map((participantId) => ({ participantId, reason: 'affected' }))], ...(named.length && { note: String(new FormData(e.currentTarget).get('note')) }) }, i.version); }}>
      <p>{tx('br.session.affected.intro')}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="check-list">{s.attendance.filter((a) => isVoter(a) && a.present).map((a) => <label key={a.participantId} className="check"><input type="checkbox" disabled={own.includes(a)} checked={ids.includes(a.participantId)} onChange={(e) => setIds(e.target.checked ? [...ids, a.participantId] : ids.filter((x) => x !== a.participantId))} />{a.name}</label>)}</div>
      {own.map((a) => <p key={a.participantId}>{tx('br.session.affected.own', { name: a.name })}</p>)}
      {named.length > 0 && <div className="field"><label htmlFor={noteId}>{tx('br.session.affected.why', { name: named.map((a) => a.name).join(', ') })}</label><textarea id={noteId} name="note" className="textarea" rows={2} minLength={3} maxLength={500} required defaultValue={i.affectedNote ?? ''} /><span className="hint">{tx('br.session.affected.whyHint')}</span></div>}
      <div className="actions-row"><button className="btn" aria-busy={busy} disabled={busy}>{tx('br.session.affected.save')}</button></div>
    </form>
  );
}

/** The item the council is dealing with now: what silence means, who votes, the vote, its stored result. */
export function Item({ s, i, canSuspend, onNext }: { s: Session; i: SessionItem; canSuspend: boolean; onNext: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [form, setForm] = useState<string | null>(null); // 'new', the id of a resolution to correct, or closed
  const period = i.case?.periods[0];
  const canVote = i.admitted && i.quorum && !i.dropped && !i.restricted;
  const wants = i.goal === 'resolution' && !i.dropped;
  const showNew = canVote && (form === 'new' || (wants && !i.resolutions.length && !i.text));
  return (
    <div className="punkt">
      <h2>{tx('br.session.item', { n: i.position })}: {i.title}</h2>
      {i.case && (
        <div className="lage">
          {period?.word && <AnswerWord value={period.word} />}
          <div>{i.case.periods.map((p) => <PeriodState key={p.key} period={p} />)}<p><Link to={`/anfragen/${i.case.id}`}>{tx('br.case.ref', { number: i.case.number })}, {tx(`br.kind.${i.case.kind}`)}</Link></p></div>
        </div>
      )}
      <p className="stimmen"><b>{counted(tx, 'voters', i.voters, { seats: s.seats })}</b> {tx(i.quorum ? 'br.session.quorum' : 'br.session.noQuorumNow', { base: s.base, needed: Math.ceil(s.base / 2) })}</p>
      {i.restricted && <p className="alert alert-warn">{tx('br.session.restricted')}</p>}
      {i.dropped && <p>{tx('br.session.dropped')}</p>}
      {wants && !i.resolutions.length && !i.admitted && <Admission key={i.voters} s={s} i={i} />}
      {i.resolutions.map((r) => (form === r.id ? <VoteForm key={r.id} s={s} i={i} edit={r} onDone={() => setForm(null)} /> : (
        <ResolutionBlock key={r.id} r={r} actions={<>
          {!i.restricted && <button type="button" className="btn" onClick={() => setForm(r.id)}>{tx('br.session.correct')}</button>}
          {canSuspend && r.adopted && !r.suspension && !r.confirmsId && <Suspend r={r} meetingId={s.meetingId} today={s.today} />}
        </>} />
      )))}
      {showNew && <VoteForm key={`${i.id}-${i.resolutions.length}`} s={s} i={i} onDone={() => setForm(null)} />}
      {!showNew && !form && (i.resolutions.length > 0 || i.dropped || !!i.text) && <div className="actions-row"><button type="button" className="btn btn-primary" onClick={onNext}>{tx('br.session.next')}</button>{canVote && <button type="button" className="btn" onClick={() => setForm('new')}>{tx(i.resolutions.length ? 'br.session.voteMore' : 'br.session.vote')}</button>}</div>}
      {wants && i.admitted && i.addedOn && !i.admission && !i.resolutions.length && <details className="mehr"><summary>{tx('br.session.admission.doubt', { day: fmt.day(i.addedOn) })}</summary><Admission key={i.voters} s={s} i={i} /></details>}
      {!i.restricted && <details className="mehr"><summary>{tx('br.session.affected.title')}</summary><Affected key={i.version} s={s} i={i} /></details>}
      {wants || i.text ? <details className="mehr"><summary>{tx('br.session.text.title')}</summary><ItemText key={i.version} s={s} i={i} primary={false} /></details> : <ItemText key={i.version} s={s} i={i} primary />}
    </div>
  );
}
