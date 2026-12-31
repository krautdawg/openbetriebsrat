import { useState } from 'react';
import type { Absence, CouncilPage } from '../../../../shared/br/council.ts';
import { ABSENCE_REASONS } from '../../../../shared/br/common.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { ActForm, notOver, Pick } from './parts.tsx';

/** Absences from today on. Everybody enters their own, the chair those of all; there is no field for an illness. */
export function Absences({ absences, page, canWrite }: { absences: Absence[]; page: CouncilPage; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const today = todayLocal();
  const [open, setOpen] = useState<'new' | Absence>();
  const close = () => setOpen(undefined);
  return (
    <section className="section" aria-labelledby="absences">
      <div className="section-head"><h2 id="absences">{tx('br.council.absence.title')}</h2><button className="btn" onClick={() => setOpen('new')}>{tx('br.council.absence.add')}</button></div>
      {absences.length === 0 ? <p className="muted">{tx('br.council.absence.none')}</p> : (
        <ul className="sitze abwesend" aria-label={tx('br.council.absence.title')}>
          {absences.map((a) => (
            <li key={a.id}>
              <div className="wer"><h3>{a.name}</h3><p>{tx('br.council.absence.span', { from: fmt.day(a.startsOn), to: fmt.day(a.endsOn), reason: tx(`br.council.absence.${a.reason}`) })}</p></div>
              {(canWrite || a.own) && <button className="btn" aria-label={tx('br.council.absence.removeLabel', { name: a.name, day: fmt.day(a.startsOn) })} onClick={() => setOpen(a)}>{tx('br.council.absence.remove')}</button>}
            </li>
          ))}
        </ul>
      )}
      <Sheet title={tx(open === 'new' || !open ? 'br.council.absence.add' : 'br.council.absence.removeTitle')} open={!!open} onClose={close}>
        {open === 'new' && (
          <ActForm label={tx('br.council.absence.add')} submit={tx('br.council.absence.submit')} onCancel={close} done={close} send={(f) => api('/absences', { method: 'POST', body: { mandateId: f.who || undefined, startsOn: f.startsOn, endsOn: f.endsOn, reason: f.why } })}>
            {(at) => (
              <>
                {canWrite && <Pick label={tx('br.council.absence.who')} name="who" options={[['', tx('br.council.absence.me')], ...page.mandates.filter((m) => m.kind !== 'office' && notOver(m, today)).map((m) => [m.id, m.person.name] as const)]} />}
                <div className="form-row">
                  <Field label={tx('br.council.absence.from')} name="startsOn" type="date" required defaultValue={today} error={at('startsOn')} />
                  <Field label={tx('br.council.absence.to')} name="endsOn" type="date" required min={today} error={at('endsOn')} />
                </div>
                <fieldset className="choice">
                  <legend>{tx('br.council.absence.why')}</legend>
                  {ABSENCE_REASONS.map((r) => <label key={r}><input type="radio" name="why" value={r} required /><span className="o">{tx(`br.council.absence.${r}`)}</span>{r === 'other' && <span className="d">{tx('br.council.absence.otherHint')}</span>}</label>)}
                </fieldset>
              </>
            )}
          </ActForm>
        )}
        {open && open !== 'new' && (
          <ActForm label={tx('br.council.absence.removeTitle')} submit={tx('br.council.absence.removeSubmit')} onCancel={close} done={close} send={() => api(`/absences/${open.id}`, { method: 'DELETE' })}>
            {() => <p>{tx('br.council.absence.removeAsk', { name: open.name, from: fmt.day(open.startsOn), to: fmt.day(open.endsOn) })}</p>}
          </ActForm>
        )}
      </Sheet>
    </section>
  );
}
