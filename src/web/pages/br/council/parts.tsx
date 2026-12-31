import { useId, useState, type FormEvent, type ReactNode, type SelectHTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CouncilPage, Mandate, Term } from '../../../../shared/br/council.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';

export const useCouncil = () => useQuery({ queryKey: ['council'], queryFn: () => api<CouncilPage>('/council') });
/** Rights, open setup steps and accounts follow from the council, so all of them are read again. */
export function useReload() {
  const qc = useQueryClient();
  return () => Promise.all([['council'], ['absences'], ['council-me'], ['me'], ['overview-counts'], ['users']].map((queryKey) => qc.invalidateQueries({ queryKey })));
}
export const running = (m: { startsOn: string; endsOn: string | null }, day: string) => m.startsOn <= day && (!m.endsOn || m.endsOn >= day);
export const notOver = (m: { endsOn: string | null }, day: string) => !m.endsOn || m.endsOn >= day;

type Values = Record<string, string>;
interface FormProps<T> {
  label: string;
  submit: string;
  /** Answers the request; its result goes to `done` after everything is read again. */
  send: (f: Values) => Promise<T>;
  done: (result: T) => void;
  onCancel: () => void;
  cancel?: string;
  children: (at: (field: string) => string | undefined) => ReactNode;
}

/** A form of the council: sends itself, shows refusals beside the field or on top, keeps the input when saving fails. */
export function ActForm<T>({ label, submit, send, done, onCancel, cancel, children }: FormProps<T>) {
  const tx = useText();
  const reload = useReload();
  const [error, setError] = useState<{ e?: ApiError; top?: string }>({});
  const [busy, setBusy] = useState(false);

  async function go(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setBusy(true);
    setError({});
    try {
      const result = await send(Object.fromEntries(new FormData(form)) as Values);
      await reload();
      done(result);
    } catch (err) {
      const e = err instanceof ApiError ? err : undefined;
      // Changed by somebody else in the meantime: show the new state behind the message.
      if (e?.problem.status === 412) await reload();
      const beside = e?.problem.errors?.length && e.problem.errors.every((x) => form.elements.namedItem(x.field));
      // Drawn at once: before that no field is marked.
      flushSync(() => setError({ e, top: beside ? undefined : (e?.problem.errors?.[0]?.message ?? (e?.problem.status ? [e.problem.title, e.problem.detail].filter(Boolean).join(' ') : tx('br.council.failed'))) }));
      form.querySelector<HTMLElement>('[aria-invalid]')?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={go} aria-label={label}>
      {error.top && <div className="alert alert-error" role="alert">{error.top}</div>}
      {children((field) => error.e?.fieldError(field))}
      <div className="actions-row" style={{ marginTop: 0 }}>
        <button className="btn btn-primary" aria-busy={busy} disabled={busy}>{submit}</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>{cancel ?? tx('shell.cancel')}</button>
      </div>
    </form>
  );
}

export function Pick({ label, hint, options, ...select }: { label: string; hint?: string; options: readonly (readonly [value: string, label: string])[] } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" style={{ width: '100%' }} aria-describedby={hint && `${id}-hint`} {...select}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      {hint && <span id={`${id}-hint`} className="hint">{hint}</span>}
    </div>
  );
}

/** "Liste A, Platz 5" or "128 Stimmen", or what is missing. */
export function useSeat() {
  const tx = useText();
  return (m: Pick<Mandate, 'listLabel' | 'listPlace' | 'votes'>, election: Term['election']) =>
    election === 'lists' ? (m.listLabel && m.listPlace ? tx('br.council.seat.list', { list: m.listLabel, place: m.listPlace }) : tx('br.council.seat.noPlace'))
      : m.votes === null ? tx('br.council.seat.noVotes') : tx('br.council.seat.votes', { votes: m.votes });
}
