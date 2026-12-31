import { useId, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { z } from 'zod';
import type { deliveryInput } from '../../../../shared/br/cases.ts';
import { PROOFS, type Proof } from '../../../../shared/br/common.ts';
import { Field } from '../../../components/Field.tsx';
import { ApiError } from '../../../lib/api.ts';
import { useText } from '../../../lang/index.ts';

/**
 * When an answer arrived at the employer, with whom, and what shows it: only this takes the yellow off a case. `today`
 * comes from the server's answer. A failed save keeps the input.
 */
export function ProofForm({ today, toAuthority, onSubmit, onCancel }: { today: string; toAuthority?: boolean; onSubmit: (body: z.input<typeof deliveryInput>) => Promise<unknown>; onCancel?: () => void }) {
  const tx = useText();
  const id = useId();
  const [error, setError] = useState<ApiError | 'offline'>();
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState<Proof>('receipt_signed');
  const at = (name: string) => (error instanceof ApiError ? error.fieldError(name) : undefined);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit({ deliveredOn: f.deliveredOn!, deliveredAt: f.deliveredAt || null, deliveredTo: f.deliveredTo!, proof, proofNote: f.proofNote ?? null });
    } catch (err) {
      // Drawn at once: before that no field is marked.
      flushSync(() => setError(err instanceof ApiError ? err : 'offline'));
      form.querySelector<HTMLElement>('[aria-invalid]')?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-label={tx('br.proof.title')}>
      {error && !(error instanceof ApiError && error.problem.errors) && <div className="alert alert-error" role="alert">{error instanceof ApiError && error.problem.status ? [error.problem.title, error.problem.detail].filter(Boolean).join(' ') : tx('br.proof.failed')}</div>}
      <div className="form-row">
        <Field label={tx('br.proof.day')} name="deliveredOn" type="date" max={today} defaultValue={today} required hint={toAuthority ? undefined : tx('br.proof.dayHint')} error={at('deliveredOn')} />
        <Field label={tx('br.proof.time')} name="deliveredAt" type="time" error={at('deliveredAt')} />
      </div>
      <Field label={tx(toAuthority ? 'br.proof.toOther' : 'br.proof.to')} name="deliveredTo" required maxLength={160} error={at('deliveredTo')} />
      <fieldset className="choice">
        <legend>{tx('br.proof.kind')}</legend>
        {PROOFS.map((p) => <label key={p}><input type="radio" name={`${id}-proof`} checked={proof === p} onChange={() => setProof(p)} /><span className="o">{tx(`br.proof.${p}`)}</span></label>)}
      </fieldset>
      <Field label={tx('br.proof.note')} name="proofNote" maxLength={300} required={proof === 'other'} hint={tx('br.proof.noteHint')} error={at('proofNote')} />
      <div className="actions-row">
        <button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.proof.submit')}</button>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{tx('shell.cancel')}</button>}
      </div>
    </form>
  );
}
