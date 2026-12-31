import { type FormEvent, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useNavigate } from 'react-router';
import type { CaseAgendaAnswer } from '../../../../shared/br/cases.ts';
import { GOALS, type Goal } from '../../../../shared/br/common.ts';
import type { AgendaItem, CheckList, ItemDetail, MeetingDetail } from '../../../../shared/br/meetings.ts';
import { Field } from '../../../components/Field.tsx';
import { type TextKey, useText } from '../../../lang/index.ts';
import { api, ApiError, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { CaseFacts } from '../cases/index.tsx';
import { WhenFields, whenOf } from './MeetingForm.tsx';
import { Failure, joined, Opens, useAct } from './shared.tsx';

/** What a resolution is about decides the majority (§§ 13, 27, 28, 28a, 36, 50 BetrVG); only the majority is stored. */
const SUBJECTS = ['simple', 'rules', 'delegation', 'resignation', 'central', 'all_members', 'three_quarters'] as const;
type Subject = (typeof SUBJECTS)[number];
const majorityOf = (s: Subject) => (s === 'simple' || s === 'three_quarters' ? s : 'all_members');
/** "Herr Muster", "Frau Dr. Muster", a mail address: the usual ways a name gets into a title. */
const NAMED = /\b(Herrn?|Frau|Hr\.|Fr\.|Mr|Mrs|Ms)\.?\s+(\S+\.\s+)?\p{Lu}|\S@\S/u;

export function Agenda({ m, gaps, canWrite, canCases }: { m: MeetingDetail; gaps: CheckList['gaps']; canWrite: boolean; canCases: boolean }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const items = m.items;
  const open = canWrite && m.state !== 'cancelled' && m.state !== 'signed';
  const move = (i: number, by: number) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    void act(() => api(`/meetings/${m.id}/order`, { method: 'PUT', body: { itemIds: ids }, ifMatch: m.version }));
  };
  return (
    <section className="tagesordnung" aria-labelledby="agenda">
      <h2 id="agenda">{tx('br.meetings.agenda')}</h2>
      <Failure error={error} />
      {!items.length && <p className="muted">{tx('br.meetings.agendaEmpty')}</p>}
      {!!items.length && <ol className="tops">
        {items.map((i, n) => (
          <Top key={i.id} m={m} item={i} late={gaps.find((g) => g.itemId === i.id && g.key === 'after_target')?.text} open={open} canCases={canCases}
            moves={open && !i.announced && (
              <span className="moves">
                <button type="button" className="btn btn-ghost" disabled={busy || n === 0 || items[n - 1]!.announced} aria-label={tx('br.meetings.up', { n: i.position })} onClick={() => move(n, -1)}><ArrowUp size={20} aria-hidden /></button>
                <button type="button" className="btn btn-ghost" disabled={busy || n === items.length - 1} aria-label={tx('br.meetings.down', { n: i.position })} onClick={() => move(n, 1)}><ArrowDown size={20} aria-hidden /></button>
              </span>
            )} />
        ))}
      </ol>}
      {open && <div className="actions-row"><Opens label={tx('br.meetings.addItem')}>{(close) => <ItemForm m={m} onClose={close} />}</Opens></div>}
    </section>
  );
}

function Top({ m, item, late, open, canCases, moves }: { m: MeetingDetail; item: AgendaItem; late?: string; open: boolean; canCases: boolean; moves: React.ReactNode }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const [inside, setInside] = useState(false);
  const facts = [tx(`br.meetings.goal.${item.goal}`), item.majority !== 'simple' && tx(`br.meetings.majority.${item.majority}`), item.javVotes && tx('br.meetings.javVotesToo'), item.dropped && tx('br.meetings.dropped'), !item.announced && !!m.invitedAt && !item.draft && tx('br.meetings.notAnnounced')].filter(Boolean);
  return (
    <li data-over={item.dropped || undefined}>
      <b className="nummer" aria-hidden>{item.position}</b>
      <div className="top">
        <h3><span className="sr-only">{tx('br.meetings.top', { n: item.position })}: </span>{joined(item.title)}</h3>
        <p className="meta">{facts.join(' · ')}</p>
        {item.draft && (
          <div className="entwurf">
            <p>{tx('br.meetings.draftItem')}</p>
            {open && <div className="actions-row">
              <button type="button" className="btn" aria-busy={busy} onClick={() => void act(() => api(`/agenda-items/${item.id}/adopt`, { method: 'POST' }))}>{tx('br.meetings.adopt')}</button>
              <button type="button" className="btn btn-danger" aria-busy={busy} onClick={() => void act(() => api(`/agenda-items/${item.id}`, { method: 'DELETE' }))}>{tx('br.meetings.deleteDraft')}</button>
            </div>}
            <Failure error={error} />
          </div>
        )}
        {late && (
          <div className="luecke">
            <p>{joined(late)}</p>
            {open && canCases && <Opens label={tx('br.meetings.extra')}>{(close) => <ExtraMeeting itemId={item.id} place={m.place} onClose={close} />}</Opens>}
          </div>
        )}
        <div className="top-fuss">
          <button type="button" className="linklike auf" aria-expanded={inside} onClick={() => setInside(!inside)}>{tx('br.meetings.showItem')}<span className="sr-only"> {tx('br.meetings.top', { n: item.position })}</span></button>
          {moves}
        </div>
        {inside && <Inside m={m} item={item} open={open} />}
      </div>
    </li>
  );
}

/** Proposal and papers. Only opened on a click: with a case behind it, each look is written down. */
function Inside({ m, item, open }: { m: MeetingDetail; item: AgendaItem; open: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['agenda-item', item.id], queryFn: () => api<ItemDetail>(`/agenda-items/${item.id}`) });
  const { act, busy, error } = useAct();
  if (q.error) return <Failure error={q.error as ApiError} />;
  if (!q.data) return <div className="skeleton" style={{ height: 96 }} />;
  const i = q.data;
  const closed = i.hasCase && !i.caseId;
  // The server keeps the proposal from guests; "none entered" would be wrong for them.
  const guest = m.participants?.find((p) => p.own)?.role === 'guest';
  if (editing) return <ItemForm m={m} item={i} onClose={() => setEditing(false)} />;
  return (
    <div className="innen">
      {i.caseId && <CaseFacts caseId={i.caseId} />}
      {closed ? <p className="muted">{tx('br.meetings.caseClosed')}</p> : (i.proposal || (i.goal === 'resolution' && !guest)) && (
        <>
          <h4>{tx('br.meetings.proposal')}</h4>
          <p className={i.proposal ? 'wortlaut' : 'muted'}>{i.proposal ?? tx('br.meetings.noProposal')}</p>
        </>
      )}
      {(!closed || !!i.papers.length) && <h4>{tx('br.meetings.papers')}</h4>}
      {closed && !i.papers.length ? null : !i.papers.length ? <p className="muted">{tx('br.meetings.noPapers')}</p> : (
        <ul className="papiere">
          {i.papers.map((p) => (
            <li key={p.id}><a href={`/api/v1/agenda-items/${i.id}/files/${p.id}`} target="_blank" rel="noreferrer">{p.fileName}</a> <span className="meta">{[fmt.bytes(p.sizeBytes), p.forGuests && tx('br.meetings.paperGuests'), p.employerSecret && tx('br.meetings.paperSecret')].filter(Boolean).join(' · ')}</span></li>
          ))}
        </ul>
      )}
      {open && !item.draft && (
        <div className="actions-row">
          {!closed && (!item.announced || i.goal === 'resolution') && <button type="button" className="btn" onClick={() => setEditing(true)}>{tx(item.announced ? 'br.meetings.editProposal' : 'br.meetings.editItem')}</button>}
          {!closed && <Opens label={tx('br.meetings.addPaper')}>{(close) => <PaperForm itemId={i.id} onClose={close} />}</Opens>}
          {!item.announced && <Opens danger label={tx('br.meetings.deleteItem')}>{(close) => (
            <div className="inline-form">
              <p>{tx('br.meetings.deleteItemAsk', { title: joined(item.title) })}</p>
              <Failure error={error} />
              <div className="actions-row">
                <button type="button" className="btn btn-danger" aria-busy={busy} onClick={() => void act(() => api(`/agenda-items/${i.id}`, { method: 'DELETE' }))}>{tx('br.meetings.deleteItemYes')}</button>
                <button type="button" className="btn btn-ghost" onClick={close}>{tx('br.meetings.close')}</button>
              </div>
            </div>
          )}</Opens>}
        </div>
      )}
    </div>
  );
}

function ItemForm({ m, item, onClose }: { m: MeetingDetail; item?: ItemDetail; onClose: () => void }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const [title, setTitle] = useState(item?.title ?? '');
  const [goal, setGoal] = useState<Goal>(item?.goal ?? 'resolution');
  const [subject, setSubject] = useState<Subject>(item?.majority ?? 'simple');
  const frozen = !!item?.announced;
  const jav = m.participants?.some((p) => p.guestKind === 'jav') || item?.javVotes;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const proposal = f.has('proposal') ? { proposal: f.get('proposal') } : {};
    const resolution = goal === 'resolution';
    const body = frozen ? proposal : { title, goal, majority: resolution ? majorityOf(subject) : 'simple', javVotes: resolution && subject === 'simple' && f.get('javVotes') === 'on', ...proposal };
    const done = await act(() => (item ? api(`/agenda-items/${item.id}`, { method: 'PATCH', body, ifMatch: item.version }) : api(`/meetings/${m.id}/items`, { method: 'POST', body })));
    if (done) onClose();
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} aria-label={tx(item ? 'br.meetings.editItem' : 'br.meetings.addItem')}>
      {!frozen && (
        <>
          <Field label={tx('br.meetings.itemTitle')} name="title" required minLength={2} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} hint={tx('br.meetings.titleHint')} error={error?.fieldError('title')} />
          <div role="status">{NAMED.test(title) && <p className="alert alert-warn">{tx('br.meetings.titleName')}</p>}</div>
          <div className="field">
            <label htmlFor="i-goal">{tx('br.meetings.goal')}</label>
            <select id="i-goal" className="select" value={goal} onChange={(e) => setGoal(e.target.value as Goal)}>{GOALS.map((g) => <option key={g} value={g}>{tx(`br.meetings.goal.${g}`)}</option>)}</select>
          </div>
        </>
      )}
      {!frozen && goal === 'resolution' && (
        <>
          <div className="field">
            <label htmlFor="i-subject">{tx('br.meetings.subject')}</label>
            <select id="i-subject" className="select" value={subject} onChange={(e) => setSubject(e.target.value as Subject)} aria-describedby="i-subject-hint">{SUBJECTS.map((s) => <option key={s} value={s}>{tx(`br.meetings.subject.${s}`)}</option>)}</select>
            <span id="i-subject-hint" className="hint">{tx(`br.meetings.need.${majorityOf(subject)}`)}</span>
          </div>
          {jav && subject === 'simple' && <label className="check"><input type="checkbox" name="javVotes" defaultChecked={item?.javVotes} /> {tx('br.meetings.javVotes')}</label>}
        </>
      )}
      {goal === 'resolution' && (
        <div className="field">
          <label htmlFor="i-proposal">{tx('br.meetings.proposal')}</label>
          <textarea id="i-proposal" name="proposal" className="textarea" rows={5} maxLength={20_000} defaultValue={item?.proposal ?? ''} aria-describedby="i-proposal-hint" />
          <span id="i-proposal-hint" className="hint">{tx('br.meetings.proposalHint')}</span>
        </div>
      )}
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{tx(item ? 'br.meetings.saveItem' : 'br.meetings.createItem')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}

function PaperForm({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const tx = useText();
  const { act, busy, error } = useAct();
  const file = useRef<HTMLInputElement>(null);
  const [mark, setMark] = useState<'none' | 'guests' | 'secret'>('none');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (f && (await act(() => uploadFile(`/agenda-items/${itemId}/files`, f, { forGuests: mark === 'guests' ? 'true' : undefined, employerSecret: mark === 'secret' ? 'true' : undefined })))) onClose();
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} aria-label={tx('br.meetings.addPaper')}>
      <div className="field"><label htmlFor="p-file">{tx('br.meetings.paperFile')}</label><input ref={file} id="p-file" type="file" className="input input-file" required /></div>
      <fieldset className="form">
        <legend className="label">{tx('br.meetings.paperFor')}</legend>
        {(['none', 'guests', 'secret'] as const).map((k) => <label key={k} className="check"><input type="radio" name="mark" checked={mark === k} onChange={() => setMark(k)} /> {tx(`br.meetings.paperFor.${k}` as TextKey)}</label>)}
      </fieldset>
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{tx('br.meetings.uploadPaper')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}

/** The case goes to an extraordinary meeting on a useful day; it stays on this agenda until somebody takes it off. */
function ExtraMeeting({ itemId, place, onClose }: { itemId: string; place: string; onClose: () => void }) {
  const tx = useText();
  const navigate = useNavigate();
  const { act, busy, error } = useAct();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const meeting = whenOf(new FormData(e.currentTarget));
    const r = await act(async () => {
      const { caseId } = await api<ItemDetail>(`/agenda-items/${itemId}`);
      return api<CaseAgendaAnswer>(`/cases/${caseId}/agenda`, { method: 'POST', body: { meeting } });
    });
    if (r) void navigate(`/sitzungen/${r.meetingId}`);
  }
  return (
    <form className="inline-form" onSubmit={(e) => void submit(e)} aria-label={tx('br.meetings.extra')}>
      <WhenFields value={{ place }} error={error} prefix="meeting." />
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn" aria-busy={busy}>{tx('br.meetings.extraCreate')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}
