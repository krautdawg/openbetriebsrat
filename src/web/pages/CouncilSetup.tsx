import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ELECTIONS, HOSTING_SHAPES, LANDS, type Land, type LocalHoliday, OFFICES } from '../../shared/br/common.ts';
import { LOCAL_OF } from '../../shared/br/holidays.ts';
import type { CouncilSettingsAnswer } from '../../shared/br/settings.ts';
import { AuthLayout } from '../components/AuthLayout.tsx';
import { Field } from '../components/Field.tsx';
import { api, ApiError } from '../lib/api.ts';
import { useTitle } from '../lib/useTitle.ts';
import { useText } from '../lang/index.ts';

const ALL_STEPS = ['office', 'place', 'land', 'voters', 'term', 'hosting'] as const;
type Step = (typeof ALL_STEPS)[number];
type Answers = Record<string, string>;
/** Which question a refused field belongs to. */
const STEP_OF: Record<string, Step> = { office: 'office', employerName: 'place', establishment: 'place', land: 'land', localHolidays: 'land', overTwenty: 'voters', term: 'term', hostingShape: 'hosting' };

/** The council's own set-up after the first sign-in: one question per screen, sent together at the end (POST /council/setup). */
export function CouncilSetup() {
  const tx = useText();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const form = useRef<HTMLFormElement>(null);
  const [at, setAt] = useState(0);
  const [a, setA] = useState<Answers>({ land: 'NW' });
  const [local, setLocal] = useState<LocalHoliday[]>([]);
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({ queryKey: ['council-settings'], queryFn: () => api<CouncilSettingsAnswer>('/council/settings') });
  // Fixed by the installation: nothing to ask.
  const STEPS = ALL_STEPS.filter((s) => s !== 'hosting' || !data?.hostingFixed);
  const step = STEPS[at]!;
  useTitle(tx(`br.setup.${step}.title`));
  // A new question is a new screen: say its heading and start there.
  useEffect(() => { form.current?.querySelector<HTMLElement>('h1')?.focus(); }, [at]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const now: Answers = { ...a, ...(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>) };
    setA(now);
    setError(undefined);
    if (at < STEPS.length - 1) return setAt(at + 1);
    setBusy(true);
    try {
      await api('/council/setup', { method: 'POST', body: {
        office: now.office, employerName: now.employerName, establishment: now.establishment, land: now.land, localHolidays: local, overTwenty: now.overTwenty === 'yes', hostingShape: data?.hostingFixed ?? now.hostingShape,
        term: { seats: Number(now.seats), election: now.election, minorityGender: now.minority || null, minorityMin: now.minority ? Number(now.minorityMin) : null, startsOn: now.startsOn, regularEndOn: now.regularEndOn },
      } });
      await qc.invalidateQueries({ queryKey: ['council-me'] });
      navigate('/');
    } catch (err) {
      const problem = err instanceof ApiError ? err : new ApiError({ type: 'unknown', title: tx('br.setup.failed'), status: 0 });
      // Somebody with the other office was faster.
      if (problem.problem.type.endsWith('/already-set-up')) return void qc.invalidateQueries({ queryKey: ['council-me'] });
      setError(problem);
      const first = STEP_OF[problem.problem.errors?.[0]?.field.split('.')[0] ?? ''] ?? (problem.problem.type.includes('holiday') ? 'land' : problem.problem.type.includes('term') ? 'term' : undefined);
      if (first) setAt(STEPS.indexOf(first));
    } finally {
      setBusy(false);
    }
  }

  const text = (name: string, label: string, more: { type?: string; hint?: string; min?: number } = {}) => <Field key={name} label={label} name={name} defaultValue={a[name]} required error={error?.fieldError(name) ?? error?.fieldError(`term.${name}`)} {...more} />;
  const radio = (name: string, legend: string, options: { value: string; label: string; hint?: string }[], hidden = false): ReactNode => (
    <fieldset className="choice" key={name}>
      <legend className={hidden ? 'sr-only' : undefined}>{legend}</legend>
      {options.map((o) => (
        <label key={o.value}>
          <input type="radio" name={name} value={o.value} required checked={a[name] === o.value} onChange={() => setA({ ...a, [name]: o.value })} />
          <span className="o">{o.label}</span>{o.hint && <span className="d">{o.hint}</span>}
        </label>
      ))}
    </fieldset>
  );
  const title = tx(`br.setup.${step}.title`);

  const questions: Record<Step, () => ReactNode> = {
    office: () => radio('office', title, OFFICES.map((o) => ({ value: o, label: tx(`br.office.${o}`) })), true),
    place: () => <>{text('employerName', tx('br.setup.employer'), { hint: tx('br.setup.employerHint') })}{text('establishment', tx('br.setup.establishment'), { hint: tx('br.setup.establishmentHint') })}</>,
    land: () => (
      <>
        <div className="field">
          <label htmlFor="land">{tx('br.setup.land')}</label>
          <select id="land" name="land" className="select" value={a.land} onChange={(e) => { setA({ ...a, land: e.target.value }); setLocal([]); }}>
            {LANDS.map((l) => <option key={l} value={l}>{tx(`br.land.${l}`)}</option>)}
          </select>
        </div>
        <LocalHolidays land={a.land as Land} value={local} onChange={setLocal} />
      </>
    ),
    voters: () => radio('overTwenty', title, [{ value: 'yes', label: tx('br.setup.voters.yes') }, { value: 'no', label: tx('br.setup.voters.no'), hint: tx('br.setup.voters.noHint') }], true),
    term: () => (
      <>
        {text('seats', tx('br.setup.seats'), { type: 'number', min: 3, hint: tx('br.setup.seatsHint') })}
        {radio('election', tx('br.setup.election'), ELECTIONS.map((e) => ({ value: e, label: tx(`br.election.${e}`), hint: tx(e === 'lists' ? 'br.setup.electionLists' : 'br.setup.electionPersons') })))}
        <div className="field">
          <label htmlFor="minority">{tx('br.setup.minority')}</label>
          <select id="minority" name="minority" className="select" value={a.minority ?? ''} onChange={(e) => setA({ ...a, minority: e.target.value })}>
            <option value="">{tx('br.setup.minorityNone')}</option>
            <option value="f">{tx('br.gender.f')}</option>
            <option value="m">{tx('br.gender.m')}</option>
          </select>
        </div>
        {a.minority && text('minorityMin', tx('br.setup.minorityMin'), { type: 'number', min: 0 })}
        {text('startsOn', tx('br.setup.startsOn'), { type: 'date' })}
        {text('regularEndOn', tx('br.setup.regularEndOn'), { type: 'date', hint: tx('br.setup.regularEndHint') })}
      </>
    ),
    hosting: () => radio('hostingShape', title, HOSTING_SHAPES.map((h) => ({ value: h, label: tx(`br.hosting.${h}`), hint: data?.hostingNotes[h] })), true),
  };

  return (
    <AuthLayout>
      <form className="form" ref={form} onSubmit={submit}>
        <div>
          <h1 tabIndex={-1}>{title}</h1>
          <p className="muted">{tx(`br.setup.${step}.intro`)}</p>
        </div>
        {error && <div className="alert alert-error" role="alert">{error.problem.errors?.[0]?.message ?? [error.problem.title, error.problem.detail].filter(Boolean).join(' ')}</div>}
        {questions[step]()}
        <div className="actions-row">
          <button className="btn btn-primary" aria-busy={busy} disabled={busy}>{at === STEPS.length - 1 ? tx('br.setup.submit') : tx('br.setup.next')}</button>
          {at > 0 && <button type="button" className="btn btn-ghost" onClick={(e) => { setA({ ...a, ...(Object.fromEntries(new FormData(e.currentTarget.form!)) as Record<string, string>) }); setAt(at - 1); }}>{tx('br.setup.back')}</button>}
          <span className="meta">{tx('br.setup.step', { n: at + 1, total: STEPS.length })}</span>
        </div>
      </form>
    </AuthLayout>
  );
}

/** Holidays that hold only in parts of a state; nothing where the state has none. */
export function LocalHolidays({ land, value, onChange }: { land: Land; value: LocalHoliday[]; onChange: (v: LocalHoliday[]) => void }) {
  const tx = useText();
  return LOCAL_OF[land]?.map((h) => (
    <label key={h} className="check"><input type="checkbox" checked={value.includes(h)} onChange={(e) => onChange(e.target.checked ? [...value, h] : value.filter((x) => x !== h))} /> {tx(`br.local.${h}`)}</label>
  ));
}
