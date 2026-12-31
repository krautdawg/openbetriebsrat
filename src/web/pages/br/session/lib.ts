import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Seat, Session } from '../../../../shared/br/session.ts';
import { useText, type Tx } from '../../../lang/index.ts';
import { api, ApiError, type ApiProblem } from '../../../lib/api.ts';

export const VOTING = ['chair', 'deputy', 'member', 'stand_in'];
export const isVoter = (s: Seat) => VOTING.includes(s.role);
export const roleOf = (tx: Tx, s: Seat) => (s.standsFor ? tx('br.session.standsFor', { name: s.standsFor }) : tx(`br.session.role.${s.role}`));
/** One or many, in both languages. */
export const counted = (tx: Tx, key: 'missing' | 'tooMany' | 'voters' | 'present' | 'gapCount', count: number, vars: Record<string, number> = {}) => tx(`br.session.${key}.${count === 1 ? 'one' : 'many'}`, { count, ...vars });

/**
 * Saves a part of a session and shows the answer everywhere at once. What somebody typed stays in the form when it fails:
 * in a meeting the numbers are gone once people have left the room.
 */
export function useSave(meetingId: string) {
  const tx = useText();
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const key = ['session', meetingId];
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    try {
      const r = await work();
      if (r && typeof r === 'object' && 'attendance' in r) qc.setQueryData(key, r);
      else await qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ['resolutions'] });
      return true;
    } catch (e) {
      const p = e instanceof ApiError ? e.problem : { status: 0, title: '' } as ApiProblem;
      if (p.status === 412) void qc.invalidateQueries({ queryKey: key });
      setError(p.status === 412 ? tx('br.session.changed') : p.status === 0 || p.status >= 500 ? tx('br.session.failed') : [p.title, p.errors?.[0]?.message ?? p.detail].filter(Boolean).join(' '));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const save = (path: string, method: 'POST' | 'PUT' | 'PATCH', body: unknown, ifMatch?: string) => run(() => api<Session>(path, { method, body, ifMatch }));
  return { busy, error, run, save };
}
export type Save = ReturnType<typeof useSave>;

/** Prints the minutes: the only write that answers with a file, so it does not go through api(). */
export async function printMinutes(meetingId: string) {
  const res = await fetch(`/api/v1/meetings/${meetingId}/minutes/print`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `${meetingId}-${Date.now()}` }, body: '{}', credentials: 'same-origin' });
  if (!res.ok) throw new ApiError((await res.json()) as ApiProblem);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'Niederschrift.pdf');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
