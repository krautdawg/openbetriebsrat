import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { CaseDetail } from '../../../../shared/br/cases.ts';
import { CASE_KINDS, type CaseKind, DOCUMENTS_STATES, RECEIVERS } from '../../../../shared/br/common.ts';
import type { CouncilPage } from '../../../../shared/br/council.ts';
import type { CouncilSettingsAnswer } from '../../../../shared/br/settings.ts';
import { Field } from '../../../components/Field.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { Area, Choice, Failed, Pick } from './parts.tsx';
import { is102, is99, read, useSave } from './save.ts';

const FIELDS = ['lastName', 'firstName', 'receivedOn', 'receivedAt', 'reachedChairOn', 'completedOn', 'documentsNote', 'dueOn', 'dueSetBy', 'department', 'effectiveOn', 'note', 'provisionalOn', 'extendedTo', 'extendedOn', 'extensionNote'];
type Send = (body: Record<string, unknown>) => Promise<CaseDetail>;
const write = (c?: CaseDetail): Send => (body) => (c ? api(`/cases/${c.id}`, { method: 'PATCH', ifMatch: c.version, body }) : api('/cases', { method: 'POST', body }));

/** What a form of facts means for the API: a name only where it was changed, yes and no as such. */
function bodyOf(form: HTMLFormElement, c?: CaseDetail) {
  const { lastName, firstName, chairPrevented, receiverEntitled, ...rest } = read(form);
  const body: Record<string, unknown> = { ...rest };
  if (chairPrevented) body.chairPrevented = chairPrevented === 'yes';
  if (receiverEntitled) body.receiverEntitled = receiverEntitled === 'yes';
  if (lastName !== undefined && [firstName, lastName].filter(Boolean).join(' ') !== (c?.person?.name ?? '')) body.person = lastName || firstName ? { lastName: lastName ?? '', firstName } : null;
  // A new case leaves out what nobody knows yet.
  return c ? body : Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
}

/** The missing facts this part of the form asks for. */
const RECEIPT: string[] = ['receipt', 'receiver', 'chair_prevented', 'receiver_entitled', 'reached_chair', 'documents'];

/** Who received the request and when: the facts the period depends on. */
function Receipt({ c, at, ask = RECEIPT, kind }: { c?: CaseDetail; at: (f: string) => string | undefined; ask?: string[]; kind: CaseKind }) {
  const tx = useText();
  const [by, setBy] = useState<string | null>(c?.receivedBy ?? null);
  const [prevented, setPrevented] = useState(c?.chairPrevented == null ? null : c.chairPrevented ? 'yes' : 'no');
  const [entitled, setEntitled] = useState(c?.receiverEntitled == null ? null : c.receiverEntitled ? 'yes' : 'no');
  const [papers, setPapers] = useState<string>(c?.documents ?? 'unknown');
  const yesNo = [{ v: 'yes', o: tx('br.cases.form.yes') }, { v: 'no', o: tx('br.cases.form.no') }], messenger = by === 'other' || (by === 'deputy' && prevented === 'no');
  const wants = (m: string) => ask.includes(m);
  return (
    <>
      {wants('receipt') && (
        <div className="form-row">
          <Field label={tx('br.cases.form.receivedOn')} name="receivedOn" type="date" defaultValue={c?.receivedOn ?? ''} error={at('receivedOn')} />
          <Field label={tx('br.cases.form.receivedAt')} name="receivedAt" type="time" defaultValue={c?.receivedAt ?? ''} error={at('receivedAt')} />
        </div>
      )}
      {kind !== 'other' && <>
        {(wants('receiver') || wants('receipt')) && <Choice legend={tx('br.cases.form.receivedBy')} name="receivedBy" value={by} onChange={setBy} options={RECEIVERS.map((v) => ({ v, o: tx(`br.cases.form.by.${v}`) }))} />}
        {by === 'deputy' && <Choice legend={tx('br.cases.form.prevented')} name="chairPrevented" value={prevented} onChange={setPrevented} hint={tx('br.cases.form.preventedHint')} options={yesNo} />}
        {messenger && <Choice legend={tx('br.cases.form.entitled')} name="receiverEntitled" value={entitled} onChange={setEntitled} options={yesNo} />}
        {messenger && entitled !== 'yes' && <Field label={tx('br.cases.form.reached')} name="reachedChairOn" type="date" defaultValue={c?.reachedChairOn ?? ''} error={at('reachedChairOn')} />}
        {wants('documents') && <>
          <Choice legend={tx('br.cases.form.documents')} name="documents" value={papers} onChange={setPapers} options={DOCUMENTS_STATES.map((v) => ({ v, o: tx(`br.cases.form.doc.${v}`) }))} />
          {papers === 'complete' && c && <Field label={tx('br.cases.form.completed')} name="completedOn" type="date" defaultValue={c.completedOn ?? ''} hint={tx('br.cases.form.completedHint')} error={at('completedOn')} />}
          {papers === 'incomplete' && <Area label={tx('br.cases.form.documentsNote')} name="documentsNote" rows={2} defaultValue={c?.documentsNote ?? ''} error={at('documentsNote')} />}
        </>}
      </>}
    </>
  );
}

/** The missing facts of a case as questions, answered on the spot. */
export function Questions({ c, onAskPapers }: { c: CaseDetail; onAskPapers: () => void }) {
  const tx = useText();
  const { save, busy, error, at } = useSave(c.id);
  const missing = [...new Set(c.periods.flatMap((p) => p.missing))];
  const ask = missing.filter((m) => RECEIPT.includes(m));
  const late = missing.includes('extension_in_time'), papers = missing.includes('asked_in_time'), which = missing.includes('kind');
  if (!ask.length && !late && !papers && !which) return null;
  const count = ask.length + Number(late) + Number(papers) + Number(which);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void save(() => write(c)(bodyOf(form, c)), form);
  }
  return (
    <div>
      <h2>{tx(count === 1 ? 'br.cases.q.titleOne' : 'br.cases.q.title')}</h2>
      <p>{tx('br.cases.q.why')}</p>
      {(ask.length > 0 || late || which) && (
        <form className="form fragen" onSubmit={submit} noValidate>
          <Failed error={error} fields={FIELDS} />
          {which && <Choice legend={tx('br.cases.q.kind')} name="kind" options={(['dismissal_ordinary', 'dismissal_extraordinary', 'dismissal_run_out', 'dismissal_both'] as const).map((v) => ({ v, o: tx(`br.kind.${v}`), d: tx(`br.cases.kindHelp.${v}`) }))} />}
          {ask.length > 0 && <Receipt key={ask.join()} c={c} at={at} ask={ask} kind={c.kind} />}
          {late && <Field label={tx('br.cases.q.extension')} name="extendedOn" type="date" defaultValue={c.extendedOn ?? ''} hint={tx('br.cases.q.extensionWhy')} error={at('extendedOn')} />}
          <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.cases.q.save')}</button></div>
        </form>
      )}
      {papers && (
        <div className="fragen">
          <h3>{tx('br.cases.q.asked')}</h3>
          <p>{tx('br.cases.q.askedWhy')} {tx('br.cases.q.askedNo')}</p>
          <div className="actions-row"><button className="btn" onClick={onAskPapers}>{tx('br.cases.q.askedYes')}</button></div>
        </div>
      )}
    </div>
  );
}

/** A new request, or all facts of one that exists. Only the kind is needed. */
export function FactsForm({ c, onSaved }: { c?: CaseDetail; onSaved: (c: CaseDetail) => void }) {
  const tx = useText();
  const { save, busy, error, at } = useSave(c?.id);
  const [kind, setKind] = useState<CaseKind | null>(c?.kind ?? null);
  // Both help to fill in the form; without them it still works.
  const council = useQuery({ queryKey: ['council'], queryFn: () => api<CouncilPage>('/council'), retry: false });
  const settings = useQuery({ queryKey: ['council-settings'], queryFn: () => api<CouncilSettingsAnswer>('/council/settings'), retry: false });
  const members = council.data?.mandates.filter((m) => m.kind !== 'office') ?? [];
  const small = c ? c.smallCompany : settings.data?.settings?.overTwenty === false;
  const options = members.map((m) => <option key={m.id} value={m.id}>{m.person.name}</option>);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const saved = await save(() => write(c)(bodyOf(form, c)), form);
    if (saved) onSaved(saved);
  }
  const first = c?.person?.name.split(' ').slice(0, -1).join(' ') ?? '', last = c?.person?.name.split(' ').at(-1) ?? '';
  return (
    <form className="form" onSubmit={submit} noValidate aria-label={tx(c ? 'br.cases.facts.edit' : 'br.cases.new')}>
      {!c && <p className="muted">{tx('br.cases.form.intro')}</p>}
      <Failed error={error} fields={FIELDS} />
      <Choice className="arten" legend={tx('br.cases.form.kind')} name="kind" value={kind} onChange={(v) => setKind(v as CaseKind)} options={CASE_KINDS.map((v) => ({ v, o: tx(`br.kind.${v}`), d: tx(`br.cases.kindHelp.${v}`) }))} />
      {small && kind && is99(kind) && <p className="note">{tx('br.cases.small')}</p>}
      <div className="form-row">
        <Field label={tx('br.cases.form.lastName')} name="lastName" autoComplete="off" maxLength={80} defaultValue={last} error={at('lastName') ?? at('person')} />
        <Field label={tx('br.cases.form.firstName')} name="firstName" autoComplete="off" maxLength={80} defaultValue={first} error={at('firstName')} />
      </div>
      <Receipt c={c} at={at} kind={kind ?? 'hiring'} />
      {kind === 'other' && (
        <div className="form-row">
          <Field label={tx('br.cases.form.due')} name="dueOn" type="date" defaultValue={c?.dueOn ?? ''} hint={tx('br.cases.form.dueHint')} error={at('dueOn')} />
          <Field label={tx('br.cases.form.dueBy')} name="dueSetBy" maxLength={120} defaultValue={c?.dueSetBy ?? ''} error={at('dueSetBy')} />
        </div>
      )}
      {c && is99(kind!) && <Field label={tx('br.cases.form.provisional')} name="provisionalOn" type="date" defaultValue={c.provisionalOn ?? ''} hint={tx('br.cases.form.provisionalHint')} error={at('provisionalOn')} />}
      {c && kind !== 'other' && (
        <fieldset className="form gruppe">
          <legend>{tx('br.cases.form.extension')}</legend>
          <p className="meta">{tx('br.cases.form.extensionHint')} {kind === 'dismissal_both' && tx('br.cases.form.extensionBoth')}</p>
          <div className="form-row">
            <Field label={tx('br.cases.form.extendedTo')} name="extendedTo" type="date" defaultValue={c.extendedTo ?? ''} error={at('extendedTo')} />
            <Field label={tx('br.cases.form.extendedOn')} name="extendedOn" type="date" defaultValue={c.extendedOn ?? ''} error={at('extendedOn')} />
          </div>
          <Field label={tx('br.cases.form.extensionNote')} name="extensionNote" maxLength={300} defaultValue={c.extensionNote ?? ''} error={at('extensionNote')} />
        </fieldset>
      )}
      <details open={!!c}>
        <summary>{tx('br.cases.form.more')}</summary>
        <div className="form">
          <div className="form-row">
            <Field label={tx('br.cases.form.department')} name="department" maxLength={120} defaultValue={c?.department ?? ''} error={at('department')} />
            <Field label={tx('br.cases.form.effectiveOn')} name="effectiveOn" type="date" defaultValue={c?.effectiveOn ?? ''} error={at('effectiveOn')} />
          </div>
          {members.length > 0 && (
            <div className="form-row">
              <Pick label={tx('br.cases.form.responsible')} name="responsibleMandateId" defaultValue={c?.responsibleMandateId ?? ''} hint={tx('br.cases.form.responsibleHint')}><option value="">{tx('br.cases.form.nobody')}</option>{options}</Pick>
              <Pick label={tx('br.cases.form.affected')} name="affectedMandateId" defaultValue={c?.affectedMandateId ?? ''} hint={tx('br.cases.form.affectedHint')}><option value="">{tx('br.cases.form.nobody')}</option>{options}</Pick>
            </div>
          )}
          <Area label={tx('br.cases.form.note')} name="note" maxLength={5000} defaultValue={c?.note ?? ''} hint={tx('br.cases.form.noteHint')} error={at('note')} />
        </div>
      </details>
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy || !kind}>{tx(c ? 'br.cases.form.save' : 'br.cases.form.create')}</button></div>
    </form>
  );
}

/** What decides when the details may go; the only facts a closed case still takes. */
export function AfterForm({ c, onSaved }: { c: CaseDetail; onSaved: () => void }) {
  const tx = useText();
  const { save, busy, error, at } = useSave(c.id);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (await save(() => write(c)(read(form)), form)) onSaved();
  }
  return (
    <form className="form" onSubmit={submit} noValidate>
      <p className="muted">{tx('br.cases.after.text')}</p>
      <Failed error={error} fields={['dismissedOn', 'holdReason']} />
      {(is102(c.kind) || c.kind === 'protected_person') && <Field label={tx('br.cases.after.dismissedOn')} name="dismissedOn" type="date" defaultValue={c.dismissedOn ?? ''} error={at('dismissedOn')} />}
      <Field label={tx('br.cases.after.hold')} name="holdReason" maxLength={300} defaultValue={c.holdReason ?? ''} error={at('holdReason')} />
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy}>{tx('br.cases.form.save')}</button></div>
    </form>
  );
}
