import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { IMPORT_LAYOUTS, type ImportLayout } from '../../../../shared/br/common.ts';
import type { ImportPreview, ImportRun } from '../../../../shared/br/imports.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError, uploadFile } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { AnswerWord } from '../shared/AnswerWord.tsx';
import { PeriodState } from '../shared/PeriodState.tsx';
import './import.css';

const LIST = ['imports'];
/** Where the records of a list are found afterwards. */
const TARGET: Record<ImportLayout, string> = { council: '/gremium', cases: '/anfragen', resolutions: '/beschluesse' };
export const say = (e: unknown) => (e instanceof ApiError ? [e.problem.title, e.problem.errors?.[0]?.message ?? e.problem.detail].filter(Boolean).join(' ') : String(e));

/** /einlesen/:id? */
export function Import({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.import.title'));
  const { id } = useParams();
  // Stays in the browser while the page is open: a column the server dropped is assigned by sending the file again.
  const file = useRef<File>(null);
  if (me.permissions.council !== 'write') return <div className="page"><PageHead title={tx('br.import.title')} intro={tx('br.import.chairOnly')} /></div>;
  return id ? <Preview key={id} id={id} file={file} /> : <Start file={file} />;
}

type FileRef = { current: File | null };

function Start({ file }: { file: FileRef }) {
  const tx = useText();
  const fmt = useFormat();
  const go = useNavigate();
  const qc = useQueryClient();
  const done = (useLocation().state as { done?: ImportRun } | null)?.done;
  const { data: runs } = useQuery({ queryKey: LIST, queryFn: () => api<ImportRun[]>('/imports') });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState<ImportRun>();
  const [undoError, setUndoError] = useState<string>();

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), chosen = f.get('file') as File, layout = f.get('layout') as ImportLayout | null;
    if (!layout) return setError(tx('br.import.chooseLayout'));
    if (!chosen?.size) return setError(tx('br.import.chooseFile'));
    setBusy(true);
    setError(undefined);
    try {
      const p = await uploadFile<ImportPreview>('/imports', chosen, { layout });
      file.current = chosen;
      qc.setQueryData(['import', p.id], p);
      await go(`/einlesen/${p.id}`);
    } catch (err) {
      setError(say(err));
      setBusy(false);
    }
  }
  async function undo() {
    setUndoError(undefined);
    try {
      await api(`/imports/${undoing!.id}/undo`, { method: 'POST' });
      setUndoing(undefined);
      await qc.invalidateQueries();
    } catch (err) {
      setUndoError(say(err));
    }
  }

  return (
    <div className="page">
      <PageHead title={tx('br.import.title')} intro={tx('br.import.intro')} />
      {done && <p className="alert alert-ok" role="status" style={{ marginBottom: 'var(--s-5)' }}>{tx('br.import.done', { count: done.counts.new ?? 0, file: done.fileName })} <Link to={TARGET[done.layout]}>{tx(`br.import.show.${done.layout}`)}</Link></p>}
      <form className="form council-form" onSubmit={send} noValidate>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <fieldset className="choice">
          <legend>{tx('br.import.which')}</legend>
          {IMPORT_LAYOUTS.map((l) => <label key={l}><input type="radio" name="layout" value={l} /><span className="o">{tx(`br.import.layout.${l}`)}</span><span className="d">{tx(`br.import.layoutHint.${l}`)}</span></label>)}
        </fieldset>
        <div className="field">
          <label htmlFor="import-file">{tx('br.import.file')}</label>
          <input id="import-file" name="file" type="file" className="input input-file" accept=".xlsx,.csv,.txt" aria-describedby="import-file-hint" />
          <span id="import-file-hint" className="hint">{tx('br.import.fileHint')}</span>
        </div>
        <div className="actions-row"><button className="btn btn-primary" disabled={busy} aria-busy={busy}>{tx(busy ? 'br.import.checking' : 'br.import.check')}</button></div>
      </form>

      {!!runs?.length && (
        <section className="section" aria-labelledby="runs">
          <h2 id="runs">{tx('br.import.runs')}</h2>
          <ul className="uebernahmen">
            {runs.map((r) => (
              <li key={r.id}>
                <div>
                  <h3>{r.fileName}</h3>
                  <p>{tx(`br.import.layout.${r.layout}`)}. {tx(`br.import.status.${r.status}`, { day: fmt.dateTime(r.committedAt ?? r.createdAt), count: r.counts.new ?? 0 })}</p>
                </div>
                {r.status === 'preview' && <Link className="btn" to={`/einlesen/${r.id}`}>{tx('br.import.continue')}</Link>}
                {r.status === 'committed' && <button className="btn btn-danger" onClick={() => { setUndoError(undefined); setUndoing(r); }}>{tx('br.import.undo')}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Sheet title={tx('br.import.undoTitle')} open={!!undoing} onClose={() => setUndoing(undefined)}
        footer={<><button className="btn" onClick={() => setUndoing(undefined)}>{tx('br.import.undoKeep')}</button><button className="btn btn-danger" onClick={() => void undo()}>{tx('br.import.undo')}</button></>}>
        {undoError && <div className="alert alert-error" role="alert">{undoError}</div>}
        <p>{tx('br.import.undoText', { file: undoing?.fileName ?? '' })}</p>
      </Sheet>
    </div>
  );
}

function Preview({ id, file }: { id: string; file: FileRef }) {
  const tx = useText();
  const go = useNavigate();
  const qc = useQueryClient();
  const KEY = ['import', id];
  const { data: p, error: failed } = useQuery({ queryKey: KEY, queryFn: () => api<ImportPreview>(`/imports/${id}`) });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  /** One change at a time: every answer goes against the version the last one returned. */
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (err) {
      setError(say(err));
      if (err instanceof ApiError && err.problem.status === 412) await qc.invalidateQueries({ queryKey: KEY });
    } finally {
      setBusy(false);
    }
  }
  if (failed) return <div className="page"><PageHead title={tx('br.import.title')} /><div className="alert alert-error" role="alert">{say(failed)}</div><p><Link to="/einlesen">{tx('br.import.back')}</Link></p></div>;
  if (!p) return <div className="page"><div className="skeleton" style={{ width: 280 }} /></div>;
  if (p.status !== 'preview') return <div className="page"><PageHead title={p.fileName} intro={tx('br.import.over')} /><p><Link to="/einlesen">{tx('br.import.back')}</Link></p></div>;

  const decide = (key: string, value: string) => run(async () => { qc.setQueryData(KEY, await api<ImportPreview>(`/imports/${id}`, { method: 'PATCH', ifMatch: p.version, body: { decisions: { [key]: value } } })); });
  const commit = () => run(async () => {
    const done = await api<ImportRun>(`/imports/${id}/commit`, { method: 'POST' });
    await go('/einlesen', { state: { done } });
    await qc.invalidateQueries();
  });
  const assign = (mapping: Record<string, string | null>) => run(async () => {
    const dropped = new Set(p.columns.filter((c) => !c.field).map((c) => c.name));
    if (!Object.entries(mapping).some(([name, f]) => f && dropped.has(name))) return void qc.setQueryData(KEY, await api<ImportPreview>(`/imports/${id}`, { method: 'PATCH', ifMatch: p.version, body: { mapping } }));
    if (!file.current) return setError(tx('br.import.needsFile'));
    const next = await uploadFile<ImportPreview>('/imports', file.current, { layout: p.layout, mapping: JSON.stringify(mapping) });
    qc.setQueryData(['import', next.id], next);
    await go(`/einlesen/${next.id}`, { replace: true });
  });

  const label = (key: string) => p.fields.find((f) => f.key === key)?.label ?? key;
  const { new: fresh = 0, known = 0, skipped = 0 } = p.counts;
  return (
    <div className="page">
      <PageHead title={tx('br.import.checkTitle')} intro={tx('br.import.checkIntro', { file: p.fileName })} />
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <p role="status"><b>{tx('br.import.counts', { fresh, known, skipped })}</b></p>

      {p.questions.length > 0 && (
        <section className="section" aria-labelledby="questions">
          <h2 id="questions">{tx('br.import.questions')}</h2>
          <div className="rueckfragen">
            {p.questions.map((q) => (
              <div className="field" key={q.key}>
                <label htmlFor={`q-${q.key}`}>{q.text}</label>
                <select id={`q-${q.key}`} className="select" value={q.answer ?? ''} disabled={busy} onChange={(e) => void decide(q.key, e.target.value)}>
                  {q.answer === null && <option value="">{tx('br.import.choose')}</option>}
                  {q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="section" aria-labelledby="columns">
        <h2 id="columns">{tx('br.import.columns')}</h2>
        <Columns key={p.version} p={p} busy={busy} assign={assign} />
      </section>

      <section className="section" aria-labelledby="rows">
        <h2 id="rows">{tx('br.import.rows')}</h2>
        <p className="muted">{tx(`br.import.rowsHint.${p.layout}`)}</p>
        <ul className="gelesen">{p.rows.map((r) => <Row key={r.line} r={r} layout={p.layout} label={label} busy={busy} take={(on) => void decide(`row:${r.line}`, on ? 'take' : 'skip')} />)}</ul>
      </section>

      <section className="section" aria-labelledby="finish">
        <h2 id="finish">{tx('br.import.finish')}</h2>
        {p.open.length > 0
          ? <div className="alert alert-warn" id="open"><p style={{ margin: 0 }}>{tx('br.import.open')}</p><ul style={{ margin: 0 }}>{p.open.map((o) => <li key={o}>{o}</li>)}</ul></div>
          : <p className="muted">{tx('br.import.ready')}</p>}
        <div className="actions-row">
          <button className="btn btn-primary" disabled={busy || p.open.length > 0} aria-busy={busy} aria-describedby={p.open.length ? 'open' : undefined} onClick={() => void commit()}>{tx('br.import.commit')}</button>
          <Link className="btn" to="/einlesen">{tx('br.import.other')}</Link>
        </div>
      </section>
    </div>
  );
}

function Columns({ p, busy, assign }: { p: ImportPreview; busy: boolean; assign: (m: Record<string, string | null>) => Promise<void> }) {
  const tx = useText();
  const dropped = p.columns.filter((c) => !c.field);
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void assign(Object.fromEntries(p.columns.map((c, i) => [c.name, (f.get(`c${i}`) as string) || null])));
  }
  return (
    <>
      <p>{dropped.length ? tx('br.import.dropped', { names: dropped.map((c) => c.name).join(', ') }) : tx('br.import.allColumns')}</p>
      <details className="spalten" open={p.columns.length === dropped.length || p.fields.some((f) => f.required && !p.columns.some((c) => c.field === f.key))}>
        <summary>{tx('br.import.assign')}</summary>
        <form className="form" onSubmit={send}>
          {p.columns.map((c, i) => (
            <div className="field" key={c.name}>
              <label htmlFor={`c${i}`}>{c.name}</label>
              <select id={`c${i}`} name={`c${i}`} className="select" defaultValue={c.field ?? ''} aria-describedby={c.samples.length ? `c${i}-hint` : undefined}>
                <option value="">{tx('br.import.notTaken')}</option>
                {p.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
              {c.samples.length > 0 && <span className="hint" id={`c${i}-hint`}>{tx('br.import.samples', { values: c.samples.join(' | ') })}</span>}
            </div>
          ))}
          <div className="actions-row"><button className="btn" disabled={busy}>{tx('br.import.assignSave')}</button></div>
        </form>
      </details>
    </>
  );
}

/** What stands first in a row, and what is not repeated behind it. */
const HEAD: Record<ImportLayout, string[]> = { council: ['first_name', 'name'], cases: ['kind', 'name', 'first_name'], resolutions: ['number', 'topic'] };

function Row({ r, layout, label, busy, take }: { r: ImportPreview['rows'][number]; layout: ImportLayout; label: (key: string) => string; busy: boolean; take: (on: boolean) => void }) {
  const tx = useText();
  const head = HEAD[layout].map((k) => r.values[k]).filter(Boolean).join(layout === 'council' ? ' ' : ', ');
  const rest = Object.entries(r.values).filter(([k, v]) => v && k !== 'wording' && !HEAD[layout].includes(k)).map(([k, v]) => `${label(k)}: ${v}`);
  const word = r.periods.find((p) => p.word)?.word, shown = layout === 'cases';
  const out = r.state !== 'new';
  return (
    <li className={[shown && 'gerechnet', out && 'raus'].filter(Boolean).join(' ') || undefined}>
      {shown && (word && !out ? <AnswerWord value={word} /> : <span className="kachel leerfeld" />)}
      <div>
        <h3>{head || tx('br.import.line', { line: r.line })}</h3>
        <p className="inhalt">{[head && tx('br.import.line', { line: r.line }), ...rest].filter(Boolean).join(' · ')}</p>
        {r.values.wording && <p className="wortlaut">{r.values.wording}</p>}
        {!out && r.periods.map((p) => <PeriodState key={p.key} period={p} />)}
        {r.problems.map((x) => <p className="fehler" key={x}>{x}</p>)}
        {r.notes.map((x) => <p key={x}>{x}</p>)}
      </div>
      {/* A row that stays out for a reason of its own has nothing to tick. */}
      {(r.state === 'new' || (r.state === 'skipped' && !r.problems.length && !r.notes.length)) && <label className="nehmen"><input type="checkbox" checked={!out} disabled={busy} onChange={(e) => take(e.target.checked)} />{tx('br.import.take')}<span className="sr-only"> {tx('br.import.line', { line: r.line })}</span></label>}
    </li>
  );
}
