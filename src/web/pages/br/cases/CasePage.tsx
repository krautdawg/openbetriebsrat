import { useState, type FormEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CaseDetail, CasePeriod, Reply } from '../../../../shared/br/cases.ts';
import type { Attachment } from '../../../../shared/br/common.ts';
import { HOLIDAY_ACTS, HOLIDAYS_READ_ON } from '../../../../shared/br/holidays.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ResolutionLine } from '../session/index.tsx';
import { AnswerWord } from '../shared/AnswerWord.tsx';
import { paragraphKey } from '../shared/CaseRef.tsx';
import { PeriodState } from '../shared/PeriodState.tsx';
import { AfterForm, FactsForm, Questions } from './FactsForm.tsx';
import { Failed, Pick, useWeekday } from './parts.tsx';
import { ReplyForm, usable } from './ReplyForm.tsx';
import { caseKey, is102, is99, useSave } from './save.ts';
import { AgendaForm, CloseForm, DeliveryStep, LetterLink, ReasonForm, VoteStep } from './steps.tsx';
import './cases.css';

type Panel = { do: 'facts' | 'questions' | 'ask' | 'reply' | 'agenda' | 'close' | 'reopen' | 'after' } | { do: 'edit' | 'deliver' | 'void'; r: Reply };

/** One case: the word and what silence means on the left, the next step on the right, then how the day comes about. */
export function CasePage({ id, me }: { id: string; me: Me }) {
  const tx = useText();
  const { day } = useFormat();
  const { data: c, error } = useQuery({ queryKey: caseKey(id), queryFn: () => api<CaseDetail>(`/cases/${id}`) });
  const title = c ? `${tx('br.case.ref', { number: c.number })}: ${tx(`br.kind.${c.kind}`)}` : tx('br.cases.title');
  useTitle(c ? tx('br.case.ref', { number: c.number }) : title);
  const [panel, setPanel] = useState<Panel>();
  if (error) return <div className="page"><PageHead title={title} /><p className="alert alert-error" role="alert">{tx('br.cases.notFound')}</p><p><Link to="/anfragen">{tx('br.cases.all')}</Link></p></div>;
  if (!c) return <div className="page"><PageHead title={title} /><div className="skeleton" style={{ height: 340 }} /></div>;

  const canWrite = me.permissions.cases === 'write' && !c.erased, change = canWrite && !c.closedOn;
  const close = () => setPanel(undefined);
  const about = [c.person?.name ?? tx('br.cases.nameless'), c.department, c.effectiveOn && tx('br.cases.from', { day: day(c.effectiveOn) })].filter(Boolean).join(', ');
  // The letter as it stands now, so that a save after somebody else's change has the right version.
  const letter = panel && 'r' in panel ? c.replies.find((r) => r.id === panel.r.id) : undefined;
  const words = c.periods.some((p) => p.word);
  const heading: Record<Panel['do'], string> = {
    facts: tx('br.cases.facts.edit'), questions: tx('br.cases.q.open'), ask: tx('br.cases.reply.askTitle'), reply: tx('br.cases.reply.title'), agenda: tx('br.cases.history.agenda'), close: tx('br.cases.close.title'),
    reopen: tx('br.cases.reopen.title'), after: tx('br.cases.after.edit'), edit: tx('br.cases.reply.editTitle'), deliver: tx('br.cases.letter.title'), void: tx('br.cases.letter.voidTitle'),
  };

  return (
    <div className="page">
      <PageHead title={title} intro={<><b>{c.erased ? tx('br.cases.erased') : about}</b><br />{c.kind !== 'other' && `${tx(paragraphKey(c.kind))}. `}{tx('br.cases.head')}</>} />
      <section className={words ? 'antwort' : 'antwort ohne'} aria-label={tx('br.case.ref', { number: c.number })}>
        <div className="gross">{c.periods.map((p) => <PeriodTile key={p.key} p={p} c={c} />)}{!c.periods.length && <p>{tx('br.cases.noDate')}</p>}</div>
        <div className="schritt">
          {c.closedOn ? <Closed c={c} onReopen={me.permissions.council === 'write' && !c.erased ? () => setPanel({ do: 'reopen' }) : undefined} /> : change && <Next key={`${c.nextStep}-${c.replies.length}`} c={c} open={setPanel} />}
          {change && c.nextStep !== 'complete_facts' && c.periods.some((p) => p.missing.some((m) => m !== 'no_statutory_period')) && <div className="actions-row"><button className="btn" onClick={() => setPanel({ do: 'questions' })}>{tx('br.cases.q.open')}</button></div>}
          {c.smallCompany && is99(c.kind) && <p className="note">{tx('br.cases.small')}</p>}
        </div>
      </section>

      {c.periods.some((p) => p.steps.length) && <Calculation c={c} />}
      <History c={c} change={change} open={setPanel} />
      {change && (
        <div className="actions-row">
          {usable(c).length > 0 && c.nextStep !== 'write_reply' && <button className="btn" onClick={() => setPanel({ do: 'reply' })}>{tx('br.cases.history.write')}</button>}
          {c.nextStep !== 'ask_documents' && <button className="btn" onClick={() => setPanel({ do: 'ask' })}>{tx('br.cases.next.ask_documents')}</button>}
          {c.nextStep !== 'put_on_agenda' && <button className="btn" onClick={() => setPanel({ do: 'agenda' })}>{tx('br.cases.history.agenda')}</button>}
          {c.nextStep !== 'close' && <button className="btn" onClick={() => setPanel({ do: 'close' })}>{tx('br.cases.close.title')}</button>}
        </div>
      )}
      <Details c={c} change={change} after={canWrite} open={setPanel} />
      <Files c={c} change={change} />
      <section className="section" aria-labelledby="readers">
        <h2 id="readers">{tx('br.cases.readers')}</h2>
        <ul className="leser">{c.readers.map((r) => <li key={r.name + r.at}><span>{r.name}</span> <span className="meta"><When at={r.at} /></span></li>)}</ul>
      </section>

      <Sheet title={panel ? heading[panel.do] : ''} open={!!panel} onClose={close}>
        {panel?.do === 'facts' && <FactsForm c={c} onSaved={close} />}
        {panel?.do === 'questions' && <Questions c={c} onAskPapers={() => setPanel({ do: 'ask' })} />}
        {panel?.do === 'ask' && <ReplyForm c={c} preset="ask_documents" onSaved={close} />}
        {panel?.do === 'reply' && <ReplyForm c={c} onSaved={close} />}
        {panel?.do === 'agenda' && <AgendaForm c={c} onSaved={close} />}
        {panel?.do === 'close' && <CloseForm c={c} onSaved={close} />}
        {panel?.do === 'after' && <AfterForm c={c} onSaved={close} />}
        {panel?.do === 'reopen' && <ReasonForm caseId={c.id} path={`/cases/${c.id}/reopen`} text={tx('br.cases.reopen.text')} label={tx('br.cases.reopen.reason')} submit={tx('br.cases.reopen')} onSaved={close} />}
        {panel?.do === 'edit' && letter && <ReplyForm c={c} letter={letter} onSaved={close} />}
        {panel?.do === 'deliver' && letter && <DeliveryStep c={c} r={letter} onSaved={close} />}
        {panel?.do === 'void' && letter && <ReasonForm caseId={c.id} path={`/replies/${letter.id}/void`} text={tx('br.cases.letter.voidText')} label={tx('br.cases.letter.reason')} submit={tx('br.cases.letter.void')} onSaved={close} />}
      </Sheet>
    </div>
  );
}

const When = ({ at }: { at: string }) => { const tx = useText(), fmt = useFormat(); return <>{tx('br.cases.readers.at', { at: fmt.dateTime(at) })}</>; };

function PeriodTile({ p, c }: { p: CasePeriod; c: CaseDetail }) {
  const tx = useText();
  const { day } = useFormat();
  return (
    <div className="frist">
      {p.word && <AnswerWord value={p.word} />}
      {c.periods.length > 1 && p.key !== 'set' && <h3>{tx(`br.cases.period.${p.key}`)}</h3>}
      <PeriodState period={p} />
      {p.plainEndsOn && p.plainEndsOn !== p.endsOn && <p className="muted">{tx('br.cases.plain', { day: day(p.plainEndsOn) })}</p>}
      {is102(c.kind) && c.completedOn && <p className="muted">{tx('br.cases.completed102')}</p>}
      {p.lateReceipt && !c.closedOn && <p className="muted">{tx('br.cases.late')}</p>}
    </div>
  );
}

/** Written, but a second vote after a suspension has replaced its resolution. */
const outdated = (c: CaseDetail, r: Reply) => !r.delivery && !r.voided && c.resolutions.some((v) => v.id === r.resolutionId && v.replaced);
/** The letter whose arrival is entered first. */
const waitingFor = (c: CaseDetail) => (c.nextStep === 'enter_delivery' ? c.replies.find((r) => !r.voided && !r.delivery && !outdated(c, r)) : undefined);

/** The one thing to do now, with the only filled button of the page. */
function Next({ c, open }: { c: CaseDetail; open: (p: Panel) => void }) {
  const tx = useText();
  const waiting = waitingFor(c);
  switch (c.nextStep) {
    case 'complete_facts': return <Questions c={c} onAskPapers={() => open({ do: 'ask' })} />;
    case 'ask_documents': return <div><h2>{tx('br.cases.reply.askTitle')}</h2><ReplyForm c={c} preset="ask_documents" /></div>;
    case 'dispute_urgency': return usable(c).length ? <div><h2>{tx('br.cases.next.dispute_urgency')}</h2><p>{tx('br.cases.urgent')} {tx('br.cases.reply.d.dispute_urgency')}</p><ReplyForm c={c} preset="dispute_urgency" /></div> : <VoteStep c={c} onOther={() => open({ do: 'agenda' })} />;
    case 'put_on_agenda': case 'record_resolution': return <VoteStep c={c} onOther={() => open({ do: 'agenda' })} />;
    case 'write_reply': return <div><h2>{tx('br.cases.reply.title')}</h2><ReplyForm c={c} /></div>;
    case 'enter_delivery': return waiting ? (
      <div>
        <h2>{tx('br.cases.letter.title')}</h2>
        <DeliveryStep c={c} r={waiting} />
        <div className="actions-row">
          <button className="btn btn-ghost" onClick={() => open({ do: 'edit', r: waiting })}>{tx('br.cases.letter.edit')}</button>
          <button className="btn btn-ghost" onClick={() => open({ do: 'void', r: waiting })}>{tx('br.cases.letter.void')}</button>
        </div>
      </div>
    ) : null;
    case 'close': return <div><h2>{tx('br.cases.close.title')}</h2>{c.periods.every((p) => p.answeredOn) && <p>{tx('br.cases.close.done')}</p>}<CloseForm c={c} /></div>;
    case 'none': return null;
  }
}

function Closed({ c, onReopen }: { c: CaseDetail; onReopen?: () => void }) {
  const tx = useText();
  const { day } = useFormat();
  return (
    <div>
      <h2>{tx('br.cases.closedTitle')}</h2>
      <p>{tx(`br.cases.closed.${c.closedAs!}`, { day: day(c.closedOn) })}</p>
      {c.closedReason && <p>{tx('br.cases.closedReason', { reason: c.closedReason })}</p>}
      {onReopen && <div className="actions-row"><button className="btn" onClick={onReopen}>{tx('br.cases.reopen')}</button></div>}
    </div>
  );
}

/** Step, day and rule, so that everybody can check the day by hand. */
function Calculation({ c }: { c: CaseDetail }) {
  const tx = useText();
  const { day } = useFormat();
  const weekday = useWeekday();
  const received = [c.receivedAt, c.receivedBy && tx(`br.cases.facts.by.${c.receivedBy}`)].filter(Boolean).join(', ');
  const holidays = c.periods.some((p) => p.key !== 'set');
  return (
    <section className="section" aria-labelledby="calc">
      <h2 id="calc">{tx('br.cases.calc.title')}</h2>
      {c.periods.map((p) => {
        const of = p.key === 'set' ? '' : tx(`br.cases.period.${p.key}`);
        return (
          <div key={p.key}>
            {c.periods.length > 1 && <h3>{of}</h3>}
            <table className="table rechnung" aria-label={c.periods.length > 1 ? of : tx('br.cases.calc.title')}>
              <thead><tr><th scope="col">{tx('br.cases.calc.step')}</th><th scope="col">{tx('br.cases.calc.day')}</th><th scope="col">{tx('br.cases.calc.rule')}</th></tr></thead>
              <tbody>
                {p.steps.map((s) => {
                  const key = s.key === 'counted' ? `counted.${p.key as 'week' | 'three_days'}` as const : s.key;
                  return (
                    <tr key={s.key + s.day} data-step={s.key}>
                      <th scope="row">{key === 'holiday' ? tx('br.cases.calc.holiday', { name: s.holiday ? tx(`br.cases.holiday.${s.holiday}`) : '' }) : tx(`br.cases.calc.${key}`)}</th>
                      <td>{weekday(s.day)}</td>
                      <td>{[s.rule, s.key === 'received' && received, s.key === 'set' && c.dueSetBy].filter(Boolean).join('; ')}</td>
                    </tr>
                  );
                })}
                {!p.endsOn && <tr data-step="open"><th scope="row">{tx(p.missing.includes('no_statutory_period') ? 'br.missing.no_statutory_period' : 'br.cases.calc.open')}</th><td>{tx('br.cases.history.unknown')}</td><td /></tr>}
                {p.actBy && p.actBy !== p.endsOn && <tr data-step="act"><th scope="row">{tx('br.cases.calc.act')}</th><td>{weekday(p.actBy)}</td><td /></tr>}
              </tbody>
            </table>
          </div>
        );
      })}
      {holidays && <p className="meta">{tx('br.cases.calc.source', { land: tx(`br.land.${c.land}`), day: day(HOLIDAYS_READ_ON) })} <a href={HOLIDAY_ACTS[c.land]} target="_blank" rel="noreferrer">{tx('br.cases.calc.act_link')}</a></p>}
    </section>
  );
}

function History({ c, change, open }: { c: CaseDetail; change: boolean; open: (p: Panel) => void }) {
  const tx = useText();
  const { day } = useFormat();
  const lines: { on: string | null; key: string; still?: boolean; node: ReactNode }[] = [
    { on: c.receivedOn, key: 'received', node: <p><b>{tx('br.cases.history.received')}</b>{c.receivedBy && ` ${tx(`br.cases.facts.by.${c.receivedBy}`)}`}</p> },
    ...c.items.map((i) => ({ on: i.heldOn, key: i.id, node: <p><Link to={`/sitzungen/${i.meetingId}`}>{tx('br.cases.history.item', { n: i.position })}</Link></p> })),
    ...c.resolutions.map((r) => ({ on: r.heldOn, key: r.id, node: <ResolutionLine resolution={r} /> })),
    ...c.replies.map((r) => ({ on: r.delivery?.on ?? r.writtenOn, key: r.id, still: !r.delivery && !r.voided, node: <Letter c={c} r={r} change={change} open={open} /> })),
  ];
  lines.sort((a, b) => (a.on ?? '').localeCompare(b.on ?? ''));
  return (
    <section className="section" aria-labelledby="history">
      <h2 id="history">{tx('br.cases.history')}</h2>
      <ol className="verlauf">
        {lines.map((l) => <li key={l.key} className={l.still ? 'offen-schritt' : undefined}><p>{l.still ? tx('br.cases.view.open') : l.on ? day(l.on) : tx('br.cases.history.unknown')}</p><div>{l.node}</div></li>)}
      </ol>
    </section>
  );
}

function Letter({ c, r, change, open }: { c: CaseDetail; r: Reply; change: boolean; open: (p: Panel) => void }) {
  const tx = useText();
  const { day } = useFormat();
  const { save, error, busy } = useSave(c.id);
  const d = r.delivery, old = outdated(c, r);
  return (
    <>
      <p>
        <b>{tx(`br.cases.reply.k.${r.kind}`)}</b>
        {[r.covers !== 'all' && tx(`br.cases.period.${r.covers}`), r.addressedTo && tx('br.cases.letter.toAuthority', { to: r.addressedTo }), r.imported && tx('br.cases.letter.imported'), !d && !r.voided && tx(old ? 'br.cases.letter.outdated' : 'br.cases.letter.waiting')].filter(Boolean).map((s) => `, ${String(s)}`)}
      </p>
      {d && <p>{tx(d.at ? 'br.cases.letter.arrivedAt' : 'br.cases.letter.arrived', { day: day(d.on), time: d.at ?? '', to: d.to, proof: [tx(`br.proof.${d.proof}`), d.note].filter(Boolean).join('; ') })}</p>}
      {r.voided && <p>{tx('br.cases.letter.voided', { reason: r.voided.reason })}</p>}
      {r.files.map((f) => <p key={f.id}><a href={`/api/v1/replies/${r.id}/files/${f.id}`} target="_blank" rel="noreferrer">{f.fileName}</a></p>)}
      <Failed error={error} />
      {/* The next step above holds the same buttons for the letter it is about. */}
      {!r.voided && !(change && waitingFor(c)?.id === r.id) && (
        <div className="actions-row">
          {!r.imported && !old && <LetterLink r={r} />}
          {change && !d && !old && <button className="btn" onClick={() => open({ do: 'deliver', r })}>{tx('br.cases.next.enter_delivery')}</button>}
          {change && !d && <button className="btn btn-ghost" onClick={() => open({ do: 'edit', r })}>{tx('br.cases.letter.edit')}</button>}
          {change && d && <label className="btn datei-knopf" aria-busy={busy}>{tx('br.cases.letter.proof')}<input type="file" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(() => uploadFile(`/replies/${r.id}/files`, f, {})); e.target.value = ''; }} /></label>}
          {change && <button className="btn btn-ghost" onClick={() => open({ do: 'void', r })}>{tx('br.cases.letter.void')}</button>}
        </div>
      )}
    </>
  );
}

function Details({ c, change, after, open }: { c: CaseDetail; change: boolean; after: boolean; open: (p: Panel) => void }) {
  const tx = useText();
  const { day } = useFormat();
  const rows: [string, ReactNode][] = [
    [tx('br.cases.facts.person'), c.person?.name],
    [tx('br.cases.form.department'), c.department],
    [tx('br.cases.form.effectiveOn'), day(c.effectiveOn)],
    [tx('br.cases.facts.documents'), c.kind !== 'other' && [c.completedOn ? tx('br.cases.facts.completed', { day: day(c.completedOn) }) : tx(`br.cases.facts.doc.${c.documents}`), c.documentsNote].filter(Boolean).join('; ')],
    [tx('br.cases.form.provisional'), day(c.provisionalOn)],
    [tx('br.cases.form.extension'), c.extendedTo && [tx('br.cases.facts.extended', { to: day(c.extendedTo), on: day(c.extendedOn) }), c.extensionNote].filter(Boolean).join('; ')],
    [tx('br.cases.form.due'), [day(c.dueOn), c.dueSetBy].filter(Boolean).join(', ')],
    [tx('br.cases.form.note'), c.note],
  ];
  const held = [c.dismissedOn && tx('br.cases.after.dismissedSet', { day: day(c.dismissedOn) }), c.holdReason && tx('br.cases.after.set', { reason: c.holdReason })].filter(Boolean).join('. ');
  return (
    <section className="section" aria-labelledby="facts">
      <h2 id="facts">{tx('br.cases.facts')}</h2>
      <dl className="facts angaben">
        {rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="zeilen">{v}</dd></div>)}
        {held && <div><dt>{tx('br.cases.after')}</dt><dd>{held}</dd></div>}
      </dl>
      {after && <div className="actions-row">
        {change && <button className="btn" onClick={() => open({ do: 'facts' })}>{tx('br.cases.facts.edit')}</button>}
        {(is102(c.kind) || !!c.closedOn || c.kind === 'protected_person') && <button className="btn btn-ghost" onClick={() => open({ do: 'after' })}>{tx('br.cases.after.edit')}</button>}
      </div>}
    </section>
  );
}

function Files({ c, change }: { c: CaseDetail; change: boolean }) {
  const tx = useText();
  const { bytes } = useFormat();
  const { save, busy, error } = useSave(c.id);
  const [sure, setSure] = useState<string>();
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form), file = f.get('file') as File;
    if (file.size && (await save(() => uploadFile<Attachment>(`/cases/${c.id}/files`, file, { kind: String(f.get('kind') ?? 'request'), employerSecret: String(f.has('secret')) })))) form.reset();
  }
  return (
    <section className="section" aria-labelledby="files">
      <h2 id="files">{tx('br.cases.files')}</h2>
      {c.files.length ? (
        <ul className="leser">
          {c.files.map((f) => (
            <li key={f.id}>
              <span><a href={`/api/v1/cases/${c.id}/files/${f.id}`} target="_blank" rel="noreferrer">{f.fileName}</a>{f.employerSecret && <b>, {tx('br.cases.files.isSecret')}</b>} <span className="meta">{f.kind === 'extension' && `${tx('br.cases.files.kind.extension')}, `}{bytes(f.sizeBytes)}</span></span>
              {change && (sure === f.id
                ? <button className="btn btn-danger" disabled={busy} onClick={() => void save(() => api(`/cases/${c.id}/files/${f.id}`, { method: 'DELETE' }))}>{tx('br.cases.files.sure')}</button>
                : <button className="btn btn-ghost" aria-label={tx('br.cases.files.deleteFor', { name: f.fileName })} onClick={() => setSure(f.id)}>{tx('br.cases.files.delete')}</button>)}
            </li>
          ))}
        </ul>
      ) : <p className="leer-text">{tx('br.cases.files.none')}</p>}
      <Failed error={error} />
      {change && (
        <form className="form ablage" onSubmit={add}>
          <div className={c.kind !== 'other' ? 'form-row' : undefined}>
            <div className="field"><label htmlFor="case-file">{tx('br.cases.files.choose')}</label><input id="case-file" name="file" type="file" className="input input-file" required /></div>
            {c.kind !== 'other' && <Pick label={tx('br.cases.files.kind')} name="kind"><option value="request">{tx('br.cases.files.kind.request')}</option><option value="extension">{tx('br.cases.files.kind.extension')}</option></Pick>}
          </div>
          <label className="check"><input type="checkbox" name="secret" />{tx('br.cases.files.secret')}</label>
          <div className="actions-row"><button className="btn" aria-busy={busy} disabled={busy}>{tx('br.cases.files.add')}</button></div>
        </form>
      )}
    </section>
  );
}
