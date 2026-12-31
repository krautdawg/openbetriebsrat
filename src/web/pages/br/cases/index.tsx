import { useState, type FormEvent } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CaseDetail, CaseRow } from '../../../../shared/br/cases.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { useText } from '../../../lang/index.ts';
import { api, ApiError } from '../../../lib/api.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { CaseRef } from '../shared/CaseRef.tsx';
import { ImportLink } from '../shared/ImportLink.tsx';
import { CasePage } from './CasePage.tsx';
import { FactsForm } from './FactsForm.tsx';
import { Failed, Standing, Words } from './parts.tsx';
import { caseKey, useSave } from './save.ts';
import './cases.css';

type Page = { items: CaseRow[]; next: string | null };
/** Without the required second factor, reloading does not help: say what does. The notice above links to it. */
const failedText = (e: unknown, failed: string) => (e instanceof ApiError && e.problem.type.endsWith('/totp-required') ? e.problem.title : failed);
const GROUPS = ['clear_up', 'today', 'coming', 'done'] as const;

function Rows({ rows }: { rows: CaseRow[] }) {
  const tx = useText();
  return (
    <ul className="vorgaenge">
      {rows.map((r) => (
        <li key={r.id}>
          <Words periods={r.periods} />
          <CaseRef row={r} />
          <Standing row={r} />
          <Link className="btn" to={`/anfragen/${r.id}`} aria-label={tx('br.cases.nextFor', { step: tx(`br.cases.next.${r.nextStep}`), number: r.number })}>{tx(`br.cases.next.${r.nextStep}`)}</Link>
        </li>
      ))}
    </ul>
  );
}

function Groups({ rows, only = GROUPS, intro }: { rows: CaseRow[]; only?: readonly (typeof GROUPS)[number][]; intro?: boolean }) {
  const tx = useText();
  return only.map((g) => {
    const own = rows.filter((r) => r.group === g);
    return own.length > 0 && (
      <section key={g} className="section" aria-labelledby={`g-${g}`}>
        <h2 id={`g-${g}`}>{tx(`br.cases.group.${g}`)}</h2>
        {intro && <p className="muted">{tx(`br.cases.groupIntro.${g}`)}</p>}
        <Rows rows={own} />
      </section>
    );
  });
}

/** /anfragen/:id? */
export function Cases({ me }: { me: Me }) {
  const { id } = useParams();
  return id ? <CasePage key={id} id={id} me={me} /> : <CaseList me={me} />;
}

function CaseList({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.cases.title'));
  const go = useNavigate();
  const [params, setParams] = useSearchParams();
  const closed = params.get('stand') === 'abgeschlossen', adding = params.has('neu');
  const [found, setFound] = useState<CaseRow[]>();
  const { save, busy, error, at } = useSave();
  const list = useInfiniteQuery({
    queryKey: ['cases', { closed }], initialPageParam: '', getNextPageParam: (p: Page) => p.next,
    queryFn: ({ pageParam }) => api<Page>(`/cases?open=${!closed}&limit=100${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const canWrite = me.permissions.cases === 'write';

  async function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setFound(await save(() => api<CaseRow[]>('/cases/search', { method: 'POST', body: { name: new FormData(form).get('name') } }), form));
  }

  return (
    <div className="page">
      <PageHead title={tx('br.cases.title')} intro={tx('br.cases.intro')} actions={canWrite && <button className="btn btn-primary" onClick={() => setParams({ neu: '' })}>{tx('br.cases.new')}</button>} />
      <nav className="subnav" aria-label={tx('br.cases.title')}>
        <Link to="/anfragen" aria-current={closed ? undefined : 'page'} onClick={() => setFound(undefined)}>{tx('br.cases.view.open')}</Link>
        <Link to="/anfragen?stand=abgeschlossen" aria-current={closed ? 'page' : undefined} onClick={() => setFound(undefined)}>{tx('br.cases.view.closed')}</Link>
      </nav>
      <form className="namenssuche" role="search" onSubmit={search} noValidate>
        <Field label={tx('br.cases.search.label')} name="name" type="search" autoComplete="off" hint={tx('br.cases.search.hint')} error={at('name')} />
        <button className="btn" aria-busy={busy} disabled={busy}>{tx('br.cases.search.submit')}</button>
        {found && <button type="reset" className="btn btn-ghost" onClick={() => setFound(undefined)}>{tx('br.cases.search.clear')}</button>}
      </form>
      <Failed error={error} fields={['name']} />
      {found ? (
        <section className="section" aria-live="polite">
          <h2>{found.length ? tx(found.length === 1 ? 'br.cases.search.found.one' : 'br.cases.search.found.many', { count: found.length }) : tx('br.cases.search.none')}</h2>
          {found.length > 0 && <Rows rows={found} />}
        </section>
      ) : list.isError ? <p className="alert alert-error" role="alert">{failedText(list.error, tx('br.cases.failed'))}</p>
        : !list.data ? <div className="skeleton" style={{ height: 88 }} />
          : !rows.length ? <p className="leer-text">{tx(closed ? 'br.cases.empty.closed' : 'br.cases.empty.open')}</p>
            : closed ? <><h2 className="sr-only">{tx('br.cases.view.closed')}</h2><Rows rows={rows} /></> : <Groups rows={rows} intro />}
      {!found && list.hasNextPage && <div className="actions-row"><button className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('br.cases.more')}</button></div>}
      <ImportLink me={me} />
      <Sheet title={tx('br.cases.new')} open={adding} onClose={() => setParams({}, { replace: true })}>
        {adding && <FactsForm onSaved={(c) => void go(`/anfragen/${c.id}`, { replace: true })} />}
      </Sheet>
    </div>
  );
}

/** Overview: the groups Klären, Heute, Läuft with the next step of each case. */
export function CaseGroups({ me }: { me: Me }) {
  const tx = useText();
  const { data, isError, error } = useQuery({ queryKey: ['cases', 'overview'], queryFn: () => api<Page>('/cases?open=true&limit=100') });
  if (isError) return <p className="alert alert-error" role="alert">{failedText(error, tx('br.cases.failed'))}</p>;
  if (!data) return <div className="skeleton" style={{ height: 88 }} />;
  const rows = data.items.filter((r) => r.group !== 'done');
  if (rows.length) return <><Groups rows={rows} only={['clear_up', 'today', 'coming']} />{data.next && <p><Link to="/anfragen">{tx('br.cases.all')}</Link></p>}</>;
  return (
    <section className="section">
      <h2>{tx('br.cases.title')}</h2>
      <p className="leer-text">{tx('br.cases.empty.open')}</p>
      {me.permissions.cases === 'write' && <div className="actions-row"><Link className="btn" to="/anfragen?neu">{tx('br.cases.new')}</Link></div>}
    </section>
  );
}

/** On the page of an agenda item: facts and deadline of its case. Opening them is a look into the case (GET /cases/:id). */
export function CaseFacts({ caseId }: { caseId: string }) {
  const tx = useText();
  const { data: c, isError } = useQuery({ queryKey: caseKey(caseId), queryFn: () => api<CaseDetail>(`/cases/${caseId}`) });
  if (isError) return <p className="muted">{tx('br.cases.facts.failed')}</p>;
  if (!c) return <div className="skeleton" style={{ height: 88 }} />;
  return (
    <section aria-label={tx('br.case.ref', { number: c.number })}>
      <ul className="vorgaenge">
        <li>
          <Words periods={c.periods} />
          <CaseRef row={c} />
          <Standing row={c} />
          <Link className="btn" to={`/anfragen/${c.id}`}>{tx('br.cases.facts.open')}</Link>
        </li>
      </ul>
      <p><b>{c.person?.name ?? tx('br.cases.nameless')}</b>{c.department && `, ${c.department}`}</p>
      {c.note && <p className="zeilen">{c.note}</p>}
    </section>
  );
}
