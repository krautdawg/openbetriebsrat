import { useState } from 'react';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CouncilPage, Mandate, Term } from '../../../../shared/br/council.ts';
import { ELECTIONS } from '../../../../shared/br/common.ts';
import { addDays } from '../../../../shared/dates.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { AddSheet, MandateList, MandateSheet } from './Mandates.tsx';
import { ActForm, Pick, useCouncil } from './parts.tsx';

/** /gremium/amtszeit: the term that runs, and the next one from its preparation to its first day. */
export function TermPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.council.term.title'));
  const { data: page } = useCouncil();
  const canWrite = me.permissions.council === 'write';
  const fmt = useFormat();
  const [left, setLeft] = useState<{ id: string; heldOn: string }[]>([]);
  return (
    <div className="page">
      <PageHead title={tx('br.council.term.title')} actions={<Link className="btn" to="/gremium">{tx('br.council.term.back')}</Link>} />
      {left.length > 0 && <div className="alert alert-warn" role="status"><p>{tx('br.council.term.meetingsLeft')}</p><ul>{left.map((m) => <li key={m.id}><Link to={`/sitzungen/${m.id}`}>{tx('br.council.term.meetingOn', { day: fmt.day(m.heldOn) })}</Link></li>)}</ul></div>}
      {page?.term ? <><Current term={page.term} canWrite={canWrite} />{page.next ? <Next term={page.next} page={page} canWrite={canWrite} onStarted={setLeft} /> : canWrite && <Prepare term={page.term} />}</> : <div className="skeleton" style={{ width: 280 }} />}
    </div>
  );
}

function Facts({ term: t }: { term: Term }) {
  const tx = useText();
  const fmt = useFormat();
  const facts = [
    [tx('br.setup.seats'), t.reducedTo ? tx('br.council.term.reduced', { seats: t.seats, to: t.reducedTo, reason: t.reducedReason ?? '' }) : t.seats],
    [tx('br.setup.election'), tx(`br.election.${t.election}`)],
    [tx('br.council.term.minority'), t.minorityGender && t.minorityMin !== null ? tx('br.council.term.minorityOf', { min: t.minorityMin, gender: tx(`br.gender.${t.minorityGender}`) }) : tx('br.council.term.minorityNone')],
    [tx('br.council.term.starts'), fmt.day(t.startsOn)],
    [tx('br.setup.regularEndOn'), fmt.day(t.regularEndOn)],
  ] as const;
  return <dl className="facts">{facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

function TermFields({ t, next, at }: { t: Term; next?: boolean; at: (f: string) => string | undefined }) {
  const tx = useText();
  const [minority, setMinority] = useState(next ? '' : (t.minorityGender ?? ''));
  // Regular elections are every four years between March and May (§ 13 BetrVG): only a proposal.
  const first = next ? addDays(t.regularEndOn, 1) : t.startsOn;
  return (
    <>
      <Field label={tx('br.setup.seats')} name="seats" type="number" min={3} max={99} step={2} required defaultValue={t.seats} hint={tx('br.setup.seatsHint')} error={at('seats')} />
      <fieldset className="choice"><legend>{tx('br.setup.election')}</legend>{ELECTIONS.map((e) => <label key={e}><input type="radio" name="election" value={e} defaultChecked={t.election === e} required /><span className="o">{tx(`br.election.${e}`)}</span><span className="d">{tx(e === 'lists' ? 'br.setup.electionLists' : 'br.setup.electionPersons')}</span></label>)}</fieldset>
      <Pick label={tx('br.setup.minority')} name="minority" value={minority} onChange={(e) => setMinority(e.target.value)} hint={tx('br.council.term.minorityHint')} options={[['', tx('br.council.gender.none')], ['f', tx('br.gender.f')], ['m', tx('br.gender.m')]]} />
      {minority && <Field label={tx('br.setup.minorityMin')} name="minorityMin" type="number" min={0} max={99} required defaultValue={next ? '' : (t.minorityMin ?? '')} hint={tx('br.council.term.minorityZero')} error={at('minorityMin')} />}
      {next && <Field label={tx('br.council.term.starts')} name="startsOn" type="date" required defaultValue={first} hint={tx('br.council.term.startsHint')} error={at('startsOn')} />}
      <Field label={tx('br.setup.regularEndOn')} name="regularEndOn" type="date" required defaultValue={next ? `${Number(first.slice(0, 4)) + 4}-05-31` : t.regularEndOn} hint={tx('br.setup.regularEndHint')} error={at('regularEndOn')} />
    </>
  );
}
const termBody = (f: Record<string, string>) => ({ seats: Number(f.seats), election: f.election, minorityGender: f.minority || null, minorityMin: f.minority ? Number(f.minorityMin) : null, regularEndOn: f.regularEndOn });

function Edit({ t, reduce, onClose }: { t: Term; reduce?: boolean; onClose: () => void }) {
  const tx = useText();
  const [fewer, setFewer] = useState(t.reducedTo !== null);
  return (
    <div className="council-form">
      <ActForm label={tx('br.council.term.edit')} submit={tx('br.council.term.save')} onCancel={onClose} done={onClose}
        send={(f) => api(`/council-terms/${t.id}`, { method: 'PATCH', ifMatch: t.version, body: { ...termBody(f), ...(reduce && { reducedTo: fewer ? Number(f.reducedTo) : null, reducedReason: fewer ? f.reducedReason : null }) } })}>
        {(at) => (
          <>
            <TermFields t={t} at={at} />
            {reduce && <label className="check"><input type="checkbox" checked={fewer} onChange={(e) => setFewer(e.target.checked)} /> {tx('br.council.term.fewer')}</label>}
            {reduce && fewer && (
              <div className="form-row">
                <Field label={tx('br.council.term.reducedTo')} name="reducedTo" type="number" min={1} max={t.seats - 1} required defaultValue={t.reducedTo ?? ''} hint={tx('br.council.term.reducedToHint')} error={at('reducedTo')} />
                <Field label={tx('br.council.field.reason')} name="reducedReason" required minLength={3} maxLength={300} defaultValue={t.reducedReason ?? ''} error={at('reducedReason')} />
              </div>
            )}
          </>
        )}
      </ActForm>
    </div>
  );
}

function Current({ term, canWrite }: { term: Term; canWrite: boolean }) {
  const tx = useText();
  const [edit, setEdit] = useState(false);
  return (
    <section aria-labelledby="current">
      <h2 id="current" style={{ marginBottom: 'var(--s-4)' }}>{tx('br.council.term.current')}</h2>
      {edit ? <Edit t={term} reduce onClose={() => setEdit(false)} /> : <><Facts term={term} />{canWrite && <div className="actions-row"><button className="btn" onClick={() => setEdit(true)}>{tx('br.council.term.edit')}</button></div>}</>}
    </section>
  );
}

function Prepare({ term }: { term: Term }) {
  const tx = useText();
  const [open, setOpen] = useState(false);
  return (
    <section className="section" aria-labelledby="next">
      <h2 id="next">{tx('br.council.term.next')}</h2>
      <p className="muted council-prose">{tx('br.council.term.nextIntro')}</p>
      {open ? (
        <div className="council-form" style={{ marginTop: 'var(--s-4)' }}>
          <ActForm label={tx('br.council.term.prepare')} submit={tx('br.council.term.prepare')} onCancel={() => setOpen(false)} done={() => setOpen(false)} send={(f) => api('/council-terms', { method: 'POST', body: { ...termBody(f), startsOn: f.startsOn } })}>
            {(at) => <TermFields t={term} next at={at} />}
          </ActForm>
        </div>
      ) : <div className="actions-row"><button className="btn btn-primary" onClick={() => setOpen(true)}>{tx('br.council.term.prepare')}</button></div>}
    </section>
  );
}

function Next({ term, page, canWrite, onStarted }: { term: Term; page: CouncilPage; canWrite: boolean; onStarted: (planned: { id: string; heldOn: string }[]) => void }) {
  const tx = useText();
  const fmt = useFormat();
  const [open, setOpen] = useState<'edit' | 'add' | 'start'>();
  const [shown, setShown] = useState<string>();
  const close = () => setOpen(undefined);
  const members = page.nextMandates.filter((m) => m.kind === 'member');
  const m = page.nextMandates.find((x) => x.id === shown);
  const people = (empty: string) => [['', empty] as const, ...members.map((x: Mandate) => [x.id, `${x.person.name}, ${tx(`br.council.account.${x.account}`)}`] as const)];
  return (
    <section className="section" aria-labelledby="next">
      <h2 id="next">{tx('br.council.term.next')}</h2>
      <p className="muted council-prose">{term.active ? tx('br.council.term.starting', { day: fmt.day(term.startsOn) }) : tx('br.council.term.prepared')}</p>
      <div style={{ marginTop: 'var(--s-4)' }}>{open === 'edit' ? <Edit t={term} onClose={close} /> : <Facts term={term} />}</div>
      {canWrite && !open && (
        <div className="actions-row">
          {!term.active && <button className="btn btn-primary" onClick={() => setOpen('start')}>{tx('br.council.term.start')}</button>}
          <button className="btn" onClick={() => setOpen('add')}>{tx('br.council.add')}</button>
          <button className="btn" onClick={() => setOpen('edit')}>{tx('br.council.term.edit')}</button>
        </div>
      )}
      {open === 'start' && (
        <div className="council-form council-start">
          <h3>{tx('br.council.term.start')}</h3>
          <p>{tx('br.council.term.startIntro')}</p>
          <ActForm label={tx('br.council.term.start')} submit={tx('br.council.term.startSubmit')} onCancel={close} done={(r: { meetings: { id: string; heldOn: string }[] }) => { onStarted(r.meetings); close(); }} send={(f) => api<{ meetings: { id: string; heldOn: string }[] }>(`/council-terms/${term.id}/activate`, { method: 'POST', body: { from: f.from, chairMandateId: f.chair || undefined, deputyMandateId: f.deputy || undefined } })}>
            {(at) => (
              <>
                <Field label={tx('br.council.term.from')} name="from" type="date" required defaultValue={term.startsOn} hint={tx('br.council.term.fromHint')} error={at('from')} />
                <div className="form-row">
                  <Pick label={tx('br.office.chair')} name="chair" defaultValue="" options={people(tx('br.council.term.nobody'))} />
                  <Pick label={tx('br.office.deputy')} name="deputy" defaultValue="" options={people(tx('br.council.term.nobody'))} />
                </div>
              </>
            )}
          </ActForm>
        </div>
      )}
      <div className="council-next">
        {page.nextMandates.length ? <MandateList label={tx('br.council.term.next')} rows={page.nextMandates} term={term} page={page} onOpen={(x) => setShown(x.id)} /> : <p className="muted">{tx('br.council.term.empty')}</p>}
      </div>
      <AddSheet term={term} page={page} open={open === 'add'} onClose={close} />
      {m && <MandateSheet key={m.id} m={m} term={term} page={page} canWrite={canWrite} onClose={() => setShown(undefined)} />}
    </section>
  );
}
