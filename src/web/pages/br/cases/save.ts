import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import type { CaseDetail } from '../../../../shared/br/cases.ts';
import { type CaseKind, KINDS_102, KINDS_99 } from '../../../../shared/br/common.ts';
import { useText } from '../../../lang/index.ts';
import { ApiError } from '../../../lib/api.ts';

export const caseKey = (id: string) => ['case', id];
export const is99 = (k: CaseKind) => (KINDS_99 as readonly CaseKind[]).includes(k);
export const is102 = (k: CaseKind) => (KINDS_102 as readonly CaseKind[]).includes(k);
/** What the form says; an empty input is null, a radio nobody picked is absent. */
export const read = (form: HTMLFormElement) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim() || null])) as Record<string, string | null>;

/** Sends one change of a case and brings page and lists up to date. A failed save keeps the input and says so. */
export function useSave(caseId?: string) {
  const tx = useText();
  const qc = useQueryClient();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function save<T>(send: () => Promise<T>, form?: HTMLFormElement): Promise<T | undefined> {
    setBusy(true);
    setError(undefined);
    try {
      const r = await send();
      // A change of the case answers with the case; a letter or a file does not.
      const whole = r as unknown as CaseDetail | undefined;
      if (whole && typeof whole === 'object' && 'readers' in whole) qc.setQueryData(caseKey(whole.id), whole);
      else if (caseId) await qc.invalidateQueries({ queryKey: caseKey(caseId) });
      void qc.invalidateQueries({ queryKey: ['cases'] });
      void qc.invalidateQueries({ queryKey: ['overview'] });
      return r;
    } catch (err) {
      const status = err instanceof ApiError ? err.problem.status : 0;
      if (status === 412 && caseId) await qc.invalidateQueries({ queryKey: caseKey(caseId) });
      // Drawn at once: before that there is no message to show and no field marked.
      flushSync(() => {
        setBusy(false);
        setError(status === 412 ? new ApiError({ type: 'changed', title: tx('br.cases.changed'), status }) : err instanceof ApiError && status ? err : new ApiError({ type: 'unknown', title: tx('br.cases.notSaved'), status: 0 }));
      });
      const field = form?.querySelector<HTMLElement>('[aria-invalid]');
      // The button of a long form stands far below the message.
      if (field) field.focus();
      else form?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' });
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { save, busy, error, at: (name: string) => error?.fieldError(name) };
}
