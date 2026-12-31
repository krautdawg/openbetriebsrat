import { useState, type FormEvent } from 'react';
import { type CaseDetail, groundsFor, repliesFor, type Reply } from '../../../../shared/br/cases.ts';
import { COVERS, type ReplyKind } from '../../../../shared/br/common.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { Area, Choice, Failed, Pick } from './parts.tsx';
import { is102, read, useSave } from './save.ts';

/** Votes a letter may come from. */
export const usable = (c: CaseDetail) => c.resolutions.filter((r) => r.adopted && !r.replaced);

/** The letter to the employer, from an adopted resolution; asking for papers needs none. `preset` fixes the kind. */
export function ReplyForm({ c, preset, letter, onSaved }: { c: CaseDetail; preset?: ReplyKind; letter?: Reply; onSaved?: () => void }) {
  const tx = useText();
  const { day } = useFormat();
  const { save, busy, error, at } = useSave(c.id);
  const [picked, setPicked] = useState<ReplyKind | null>(letter?.kind ?? preset ?? null);
  const [resolutionId, setResolutionId] = useState((usable(c).find((r) => r.id === letter?.resolutionId) ?? usable(c).at(-1))?.id ?? '');
  const kinds = repliesFor(c.kind, !!c.provisionalOn).filter((k) => usable(c).length > 0 || k === 'ask_documents' || k === picked);
  const kind = picked, grounds = kind ? groundsFor(c.kind, kind) : [];
  const vote = c.resolutions.find((r) => r.id === resolutionId);
  const last = c.periods.map((p) => p.endsOn).filter((d) => d !== null).sort()[0];
  const needsVote = !!kind && kind !== 'ask_documents';

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = read(form);
    const body = {
      kind, covers: c.kind === 'dismissal_both' && kind === 'objection' ? 'week' : (f.covers ?? 'all'), resolutionId: needsVote ? resolutionId || null : null,
      grounds: new FormData(form).getAll('grounds').map(Number), reasons: f.reasons ?? null, addressedTo: kind === 'statement' ? (f.addressedTo ?? null) : null, writtenOn: f.writtenOn ?? undefined,
    };
    if (await save(() => (letter ? api<Reply>(`/replies/${letter.id}`, { method: 'PATCH', ifMatch: letter.version, body }) : api<Reply>(`/cases/${c.id}/replies`, { method: 'POST', body })), form)) onSaved?.();
  }

  return (
    <form className="form" onSubmit={submit} noValidate aria-label={tx(letter ? 'br.cases.reply.editTitle' : preset === 'ask_documents' ? 'br.cases.reply.askTitle' : 'br.cases.reply.title')}>
      <Failed error={error} fields={['reasons', 'addressedTo', 'writtenOn']} />
      {!preset && <Choice legend={tx('br.cases.reply.kind')} name="kind" value={kind} onChange={(v) => setPicked(v as ReplyKind)} options={kinds.map((v) => ({ v, o: tx(`br.cases.reply.k.${v}`), d: tx(v === 'objection' && c.kind === 'dismissal_run_out' ? 'br.cases.reply.d.objectionRunOut' : `br.cases.reply.d.${v}`) }))} />}
      {kind === 'ask_documents' && <p>{tx('br.cases.reply.askText')}</p>}
      {is102(c.kind) && needsVote && <p className="alert alert-warn">{tx('br.cases.reply.final')}</p>}
      {c.kind === 'dismissal_both' && needsVote && kind !== 'objection' && <Choice legend={tx('br.cases.reply.covers')} name="covers" defaultValue={letter?.covers ?? 'all'} options={COVERS.map((v) => ({ v, o: tx(`br.cases.reply.c.${v}`) }))} />}
      {needsVote && (usable(c).length ? <>
        <Pick label={tx('br.cases.reply.resolution')} value={resolutionId} onChange={(e) => setResolutionId(e.target.value)}>
          {usable(c).map((r) => <option key={r.id} value={r.id}>{tx('br.cases.reply.resolutionOf', { number: r.number, day: day(r.heldOn) })}</option>)}
        </Pick>
        {vote?.restsUntil && <p className="alert alert-warn">{last ? tx('br.cases.reply.rests', { rest: day(vote.restsUntil), last: day(last) }) : tx('br.cases.reply.restsUnknown', { rest: day(vote.restsUntil) })}</p>}
      </> : <p className="alert alert-warn">{tx('br.cases.reply.noResolution')}</p>)}
      {grounds.length > 0 && (
        <fieldset className="choice gruende">
          <legend>{tx('br.cases.reply.grounds')}</legend>
          <p className="meta">{tx('br.cases.reply.groundsHint')}</p>
          {grounds.map((g, i) => <label key={g}><input type="checkbox" name="grounds" value={i + 1} defaultChecked={letter?.grounds.includes(i + 1)} /><span lang="de">{g}</span></label>)}
        </fieldset>
      )}
      {kind && kind !== 'no_statement' && (
        <Area key={kind} label={tx(kind === 'ask_documents' ? 'br.cases.reply.papers' : ['consent', 'dispute_urgency'].includes(kind) ? 'br.cases.reply.reasonsOptional' : 'br.cases.reply.reasons')} name="reasons" rows={kind === 'ask_documents' ? 3 : 8} maxLength={20000}
          defaultValue={letter?.reasons ?? (kind === 'ask_documents' ? (c.documentsNote ?? '') : '')} hint={['refuse', 'objection', 'concerns'].includes(kind) ? tx('br.cases.reply.reasonsHint') : undefined} error={at('reasons')} />
      )}
      {kind === 'statement' && <Field label={tx('br.cases.reply.addressed')} name="addressedTo" maxLength={200} defaultValue={letter?.addressedTo ?? ''} hint={tx('br.cases.reply.addressedHint')} error={at('addressedTo')} />}
      {kind && <Field label={tx('br.cases.reply.writtenOn')} name="writtenOn" type="date" defaultValue={letter?.writtenOn ?? c.today} error={at('writtenOn')} />}
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy || !kind || (needsVote && !resolutionId)}>{tx(letter ? 'br.cases.reply.save' : 'br.cases.reply.submit')}</button></div>
    </form>
  );
}
