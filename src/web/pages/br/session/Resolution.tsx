import { useState, type FormEvent, type ReactNode } from 'react';
import type { Resolution } from '../../../../shared/br/session.ts';
import { resultOf } from '../../../../shared/br/votes.ts';
import { Field } from '../../../components/Field.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';
import { useSave } from './lib.ts';

/** One stored vote: wording, numbers, what was needed, result, and the rest of a week beside the period that keeps running. */
export function ResolutionBlock({ r, head, actions }: { r: Resolution; head?: ReactNode; actions?: ReactNode }) {
  const tx = useText();
  const fmt = useFormat();
  const x = r.suspension;
  return (
    <article className="beschluss">
      <header>
        <p className="nr">{r.number ? tx('br.session.resolution', { number: r.number }) : tx('br.session.noNumber')}{r.heldOn && `, ${fmt.day(r.heldOn)}`}{r.imported && `, ${tx('br.session.list.imported')}`}</p>
        {head}
      </header>
      {r.wording === null ? <p className="muted">{tx('br.session.wordingClosed')}</p> : <blockquote>{r.wording}</blockquote>}
      {r.imported ? <p>{[r.votesText, r.resultText].filter(Boolean).join(', ') || tx('br.session.list.noResult')}</p> : (
        <p><b>{tx(r.adopted ? 'br.session.adopted' : 'br.session.rejected')}</b> {tx('br.session.numbers', { yes: r.yes!, no: r.no!, abstained: r.abstained!, present: r.present! })} {tx(`br.session.needed.${r.majority!}`, { needed: resultOf({ base: r.base!, present: r.present!, majority: r.majority!, yes: r.yes!, no: r.no!, abstained: r.abstained!, jav: r.jav ?? undefined }).needed })}{r.jav && ` ${tx('br.session.jav.numbers', { ...r.jav })}`}</p>
      )}
      {r.confirmsId && <p>{tx('br.session.secondVote')}{r.bodyAgreed && ` ${tx('br.session.secondVoteAgreed')}`}</p>}
      {x && (
        <div className="ruht">
          <p>{tx(`br.session.suspension.by.${x.by}`, { day: fmt.day(x.on) })}</p>
          <dl>
            <div><dt>{tx('br.session.suspension.until')}</dt><dd>{fmt.day(x.restsUntil)}</dd></div>
            {(x.caseEndsOn || x.caseActBy) && <div><dt>{tx(x.caseEndsOn ? 'br.session.suspension.lastDay' : 'br.session.suspension.actBy')}</dt><dd>{fmt.day(x.caseEndsOn ?? x.caseActBy)}</dd></div>}
          </dl>
          {(x.caseEndsOn || x.caseActBy) && <p>{tx('br.session.suspension.runsOn')}</p>}
          <p>{tx(r.replacedById ? 'br.session.suspension.replaced' : 'br.session.suspension.then')}</p>
        </div>
      )}
      {actions && <div className="actions-row">{actions}</div>}
    </article>
  );
}

/** § 35: the chair notes the request of the SBV or the JAV, once and within a week. */
export function Suspend({ r, meetingId, today }: { r: Resolution; meetingId: string; today: string }) {
  const tx = useText();
  const { busy, error, save } = useSave(meetingId);
  const [open, setOpen] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await save(`/resolutions/${r.id}/suspension`, 'PUT', { by: f.get('by'), on: f.get('on') }, r.version!)) setOpen(false);
  }
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>{tx('br.session.suspension.enter')}</button>
      <Sheet title={tx('br.session.suspension.title', { number: r.number })} open={open} onClose={() => setOpen(false)}>
        {open && (
          <form className="form" onSubmit={submit}>
            <p>{tx('br.session.suspension.intro')}</p>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <fieldset className="choice"><legend>{tx('br.session.suspension.who')}</legend>
              {(['sbv', 'jav'] as const).map((v) => <label key={v}><input type="radio" name="by" value={v} required /><span className="o">{tx(`br.session.role.${v}`)}</span></label>)}
            </fieldset>
            <Field label={tx('br.session.suspension.on')} name="on" type="date" min={r.heldOn ?? undefined} max={today} defaultValue={today} required />
            <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.session.suspension.save')}</button></div>
          </form>
        )}
      </Sheet>
    </>
  );
}
