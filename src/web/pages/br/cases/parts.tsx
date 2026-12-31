import { type ReactNode, type TextareaHTMLAttributes, useId } from 'react';
import type { CasePeriod, CaseRow } from '../../../../shared/br/cases.ts';
import { useText } from '../../../lang/index.ts';
import type { ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { AnswerWord } from '../shared/AnswerWord.tsx';
import { PeriodState } from '../shared/PeriodState.tsx';

/** What went wrong, unless a field already says it. */
export const Failed = ({ error, fields = [] }: { error?: ApiError; fields?: string[] }) => {
  const p = error?.problem;
  if (!p || (p.errors?.length && p.errors.every((e) => fields.includes(e.field)))) return null;
  return <div className="alert alert-error" role="alert">{p.errors?.length ? p.errors.map((e) => e.message).join(' ') : [p.title, p.detail].filter(Boolean).join(' ')}</div>;
};

export function Area({ label, hint, error, ...input }: { label: string; hint?: string; error?: string } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} className="textarea" rows={4} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-more` : undefined} {...input} />
      {(error ?? hint) && <span id={`${id}-more`} className={error ? 'error' : 'hint'} role={error ? 'alert' : undefined}>{error ?? hint}</span>}
    </div>
  );
}

export function Choice({ legend, name, value, defaultValue, onChange, options, hint, className = '' }: { legend: string; name: string; value?: string | null; defaultValue?: string | null; onChange?: (v: string) => void; options: { v: string; o: string; d?: string }[]; hint?: string; className?: string }) {
  const id = useId();
  return (
    <fieldset className={`choice ${className}`} aria-describedby={hint ? id : undefined}>
      <legend>{legend}</legend>
      {hint && <p id={id} className="meta">{hint}</p>}
      {options.map(({ v, o, d }) => (
        <label key={v}>
          <input type="radio" name={name} value={v} {...(onChange ? { checked: value === v, onChange: () => onChange(v) } : { defaultChecked: defaultValue === v })} />
          <span className="o">{o}</span>{d && <span className="d">{d}</span>}
        </label>
      ))}
    </fieldset>
  );
}

export const Pick = ({ label, hint, children, ...select }: { label: string; hint?: ReactNode } & React.SelectHTMLAttributes<HTMLSelectElement>) => {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><select id={id} className="select" aria-describedby={hint ? `${id}-hint` : undefined} {...select}>{children}</select>{hint && <span id={`${id}-hint`} className="hint">{hint}</span>}</div>;
};

/** The day beside the weekday it falls on: people check a deadline by the weekday. */
export function useWeekday() {
  const fmt = useFormat();
  return (d: string) => `${fmt.date(`${d}T12:00:00`, { weekday: 'short' }).replace('.', '')} ${fmt.day(d)}`;
}

/** One tile per period; none where the law gives silence no meaning. */
export const Words = ({ periods }: { periods: CasePeriod[] }) => {
  const words = periods.filter((p) => p.word);
  return words.length === 1 ? <AnswerWord value={words[0]!.word!} /> : <div className="worte">{words.map((p) => <AnswerWord key={p.key} value={p.word!} />)}</div>;
};

/** Where the periods of a case stand, in words. */
export function Standing({ row }: { row: CaseRow }) {
  const tx = useText();
  const { day } = useFormat();
  if (row.closedOn) return <div className="stand"><p>{tx(`br.cases.closed.${row.closedAs!}`, { day: day(row.closedOn) })}</p></div>;
  return (
    <div className="staende">
      {row.periods.map((p) => (
        <div key={p.key}>
          {row.periods.length > 1 && p.key !== 'set' && <p className="welche">{tx(`br.cases.period.${p.key}`)}</p>}
          <PeriodState period={p} />
        </div>
      ))}
      {!row.periods.length && <div className="stand"><p>{tx('br.cases.noDate')}</p></div>}
      {(row.urgencyOpen || row.meeting) && (
        <div className="stand">
          {row.urgencyOpen && <p><b>{tx('br.cases.urgent')}</b></p>}
          {row.meeting && <p>{tx('br.cases.meetingOn', { day: day(row.meeting.heldOn) })}</p>}
        </div>
      )}
    </div>
  );
}
