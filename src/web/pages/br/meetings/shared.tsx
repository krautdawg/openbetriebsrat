import { type ReactNode, useCallback, useState } from 'react';
import { Check } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { MeetingRow } from '../../../../shared/br/meetings.ts';
import { ApiError } from '../../../lib/api.ts';
import { localeOf } from '../../../lib/format.ts';
import { useText, useUiLang } from '../../../lang/index.ts';

/** "Montag, 22. März 2027" */
export function useLongDay() {
  const { lang } = useUiLang();
  return (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(localeOf(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
/** § never stands alone at the end of a line. */
export const joined = (title: string) => title.replaceAll('§ ', '§\u00a0');

export function MeetingState({ meeting }: { meeting: MeetingRow }) {
  const tx = useText();
  return <>{tx(`br.meetings.state.${meeting.state}`)}</>;
}

/** Everything the page of a meeting shows, read again after a change. */
export function useReload() {
  const qc = useQueryClient();
  return useCallback(() => Promise.all(['meeting', 'meeting-checks', 'agenda-item', 'meetings', 'stand-in'].map((k) => qc.invalidateQueries({ queryKey: [k] }))), [qc]);
}

/** One write at a time: says what went wrong, keeps the input and reads the page again when somebody else was faster. */
export function useAct() {
  const reload = useReload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  async function act<T>(work: () => Promise<T>): Promise<T | undefined> {
    if (busy) return undefined;
    setBusy(true);
    setError(undefined);
    try {
      const r = await work();
      await reload();
      return r;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      setError(err);
      if (err.problem.status === 412 || err.problem.type.endsWith('/agenda-changed')) await reload();
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { act, busy, error, clear: () => setError(undefined) };
}

export function Failure({ error }: { error: ApiError | undefined }) {
  if (!error) return null;
  const { title, detail, errors } = error.problem;
  return <p className="alert alert-error" role="alert"><b>{title}</b>{[detail, ...(errors ?? []).map((e) => e.message)].filter(Boolean).map((t) => ` ${t}`)}</p>;
}

/** What went out. Green only with a tick, and only when everything arrived at the relay. */
export const Sent = ({ failed, parts }: { failed: number; parts: (string | false)[] }) => (
  <p className={failed ? 'alert alert-warn' : 'alert alert-ok'}>{!failed && <Check size={20} aria-hidden />} {parts.filter(Boolean).join(' ')}</p>
);

/** A button that opens its form in place, so the row it belongs to stays in sight. */
export function Opens({ label, danger, quiet, children }: { label: string; danger?: boolean; quiet?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={quiet ? 'linklike auf' : danger ? 'btn btn-danger' : 'btn'} aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="opened">{children(() => setOpen(false))}</div>}
    </>
  );
}
