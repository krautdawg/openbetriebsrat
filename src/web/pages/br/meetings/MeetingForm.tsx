import { type FormEvent, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MEETING_KINDS } from '../../../../shared/br/common.ts';
import type { MeetingDetail, MeetingRow } from '../../../../shared/br/meetings.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api, type ApiError } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Failure } from './shared.tsx';

export interface When { heldOn: string; startsAt: string; place: string }
export const whenOf = (f: FormData): When => ({ heldOn: String(f.get('heldOn')), startsAt: String(f.get('startsAt')), place: String(f.get('place')) });

/** Day, time and place, the same three fields for a new meeting, a changed one and the copy of a cancelled one. */
export function WhenFields({ value, error, prefix = '' }: { value?: Partial<When>; error?: ApiError; prefix?: string }) {
  const tx = useText();
  const wrong = (field: string) => error?.fieldError(`${prefix}${field}`);
  return (
    <>
      <div className="form-row">
        <Field label={tx('br.meetings.heldOn')} name="heldOn" type="date" required defaultValue={value?.heldOn} error={wrong('heldOn')} />
        <Field label={tx('br.meetings.startsAt')} name="startsAt" type="time" required defaultValue={value?.startsAt} error={wrong('startsAt')} />
      </div>
      <Field label={tx('br.meetings.place')} name="place" required maxLength={200} defaultValue={value?.place} error={wrong('place')} />
    </>
  );
}

/** A new meeting, or a planned one before its invitation. */
export function MeetingForm({ meeting, busy, error, onSubmit, onClose }: { meeting?: MeetingDetail; busy: boolean; error?: ApiError; onSubmit: (body: Record<string, unknown>) => void; onClose: () => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [remote, setRemote] = useState(meeting?.remoteAllowed ?? false);
  const earlier = useQuery({ queryKey: ['meetings', 'copy'], queryFn: () => api<{ items: MeetingRow[] }>('/meetings?limit=20'), enabled: !meeting });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    onSubmit({ ...whenOf(f), kind: f.get('kind'), remoteAllowed: remote, remoteUntil: remote ? f.get('remoteUntil') || null : null, ...(f.get('copyOf') && { copyOf: f.get('copyOf') }) });
  }
  return (
    <form className="inline-form meeting-form" onSubmit={submit} aria-label={tx(meeting ? 'br.meetings.change' : 'br.meetings.new')}>
      <WhenFields value={meeting} error={error} />
      <div className="field">
        <label htmlFor="m-kind">{tx('br.meetings.kind')}</label>
        <select id="m-kind" name="kind" className="select" defaultValue={meeting?.kind ?? 'regular'}>
          {MEETING_KINDS.map((k) => <option key={k} value={k}>{tx(`br.meetings.kind.${k}`)}</option>)}
        </select>
      </div>
      {!meeting && !!earlier.data?.items.length && (
        <div className="field">
          <label htmlFor="m-copy">{tx('br.meetings.copyOf')}</label>
          <select id="m-copy" name="copyOf" className="select" defaultValue="" aria-describedby="m-copy-hint">
            <option value="">{tx('br.meetings.copyNone')}</option>
            {earlier.data.items.filter((m) => m.state !== 'draft').map((m) => <option key={m.id} value={m.id}>{fmt.day(m.heldOn)}, {m.startsAt}</option>)}
          </select>
          <span id="m-copy-hint" className="hint">{tx('br.meetings.copyHint')}</span>
        </div>
      )}
      <label className="check"><input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} /> {tx('br.meetings.remote')}</label>
      {remote && <Field label={tx('br.meetings.remoteUntil')} name="remoteUntil" type="date" required defaultValue={meeting?.remoteUntil ?? undefined} hint={tx('br.meetings.remoteHint')} error={error?.fieldError('remoteUntil')} />}
      <Failure error={error} />
      <div className="actions-row">
        <button className="btn btn-primary" aria-busy={busy}>{tx(meeting ? 'br.meetings.save' : 'br.meetings.create')}</button>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{tx('br.meetings.close')}</button>
      </div>
    </form>
  );
}
