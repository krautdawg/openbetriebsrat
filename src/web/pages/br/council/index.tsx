import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { Me } from '../../../../shared/auth.ts';
import type { Absence, CouncilPage, Term as TermRow } from '../../../../shared/br/council.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ImportLink } from '../shared/ImportLink.tsx';
import { Absences } from './Absences.tsx';
import './council.css';
import { AddSheet, MandateList, MandateSheet } from './Mandates.tsx';
import { notOver, useCouncil } from './parts.tsx';

export { TermPage as Term } from './TermPage.tsx';

/** /gremium: who sits, who follows, who else works with the council, who is away. */
export function Council({ me }: { me: Me }) {
  const tx = useText();
  const fmt = useFormat();
  useTitle(tx('br.council.title'));
  const { data: page } = useCouncil();
  const { data: absences = [] } = useQuery({ queryKey: ['absences'], queryFn: () => api<Absence[]>('/absences') });
  const [add, setAdd] = useState(false);
  const [shown, setShown] = useState<string>();
  const canWrite = me.permissions.council === 'write', today = todayLocal(), t = page?.term;
  if (!page || !t) return <div className="page"><PageHead title={tx('br.council.title')} /><div className="skeleton" style={{ width: 280 }} /></div>;

  const now = page.mandates.filter((m) => notOver(m, today)), gone = page.mandates.filter((m) => !notOver(m, today));
  const members = now.filter((m) => m.kind === 'member'), m = page.mandates.find((x) => x.id === shown);
  const list = { term: t, page, absences, onOpen: (x: { id: string }) => setShown(x.id) };
  const groups = [
    { id: 'members', title: tx('br.council.members'), rows: members, free: page.freeSeats, note: [tx('br.council.taken', { taken: (t.reducedTo ?? t.seats) - page.freeSeats, seats: t.reducedTo ?? t.seats }), t.minorityGender && page.minorityCount !== null && tx('br.council.minority', { gender: tx(`br.gender.${t.minorityGender}`), count: page.minorityCount, min: t.minorityMin ?? 0 })].filter(Boolean).join(' ') },
    { id: 'substitutes', title: tx('br.council.substitutes'), rows: now.filter((x) => x.kind === 'substitute'), note: tx(now.some((x) => x.kind === 'substitute') ? 'br.council.substitutesNote' : 'br.council.noSubstitutes') },
    { id: 'guests', title: tx('br.council.guests'), rows: now.filter((x) => x.kind === 'sbv' || x.kind === 'jav'), note: tx('br.council.guestsNote') },
    { id: 'office', title: tx('br.council.office'), rows: now.filter((x) => x.kind === 'office'), note: tx('br.council.officeNote') },
  ];
  return (
    <div className="page">
      <PageHead title={tx('br.council.title')} intro={tx('br.council.intro', { seats: t.seats, election: tx(`br.election.${t.election}`), day: fmt.day(t.regularEndOn) })}
        actions={<><Link className="btn" to="/gremium/amtszeit">{tx('br.council.term.title')}</Link>{canWrite && <button className="btn btn-primary" onClick={() => setAdd(true)}>{tx('br.council.add')}</button>}</>} />
      {page.hints.length > 0 && <Hints page={page} term={t} canWrite={canWrite} />}
      {groups.map((g) => (g.rows.length > 0 || g.id === 'members' || g.id === 'substitutes') && (
        <section key={g.id} className="section" aria-labelledby={g.id}>
          <h2 id={g.id} style={{ marginBottom: 'var(--s-2)' }}>{g.title}</h2>
          <p className="muted council-prose">{g.note}</p>
          {(g.rows.length > 0 || !!g.free) && <MandateList {...list} label={g.title} rows={g.rows} free={g.free} />}
        </section>
      ))}
      <Absences absences={absences} page={page} canWrite={canWrite} />
      {gone.length > 0 && (
        <details className="section council-gone">
          <summary>{tx('br.council.gone', { count: gone.length })}</summary>
          <MandateList {...list} label={tx('br.council.goneLabel')} rows={gone} />
        </details>
      )}
      <ImportLink me={me} />
      <AddSheet term={t} page={page} open={add} onClose={() => setAdd(false)} />
      {m && <MandateSheet key={m.id} m={m} term={t} page={page} canWrite={canWrite} onClose={() => setShown(undefined)} />}
    </div>
  );
}

function Hints({ page, term: t, canWrite }: { page: CouncilPage; term: TermRow; canWrite: boolean }) {
  const tx = useText();
  const fmt = useFormat();
  const vars = { count: page.freeSeats, day: fmt.day(t.regularEndOn), gender: t.minorityGender ? tx(`br.gender.${t.minorityGender}`) : '', min: t.minorityMin ?? 0, there: page.minorityCount ?? 0 };
  return (
    <section aria-labelledby="hints">
      <h2 id="hints">{tx('br.council.hints')}</h2>
      <ul className="hinweise">
        {page.hints.map((h) => (
          <li key={h}>
            <b>{tx(h === 'free_seats' && page.freeSeats === 1 ? 'br.council.hint.free_seat' : `br.council.hint.${h}`, vars)}</b>
            <p>{tx(`br.council.hint.${h}.how`, vars)}</p>
            {canWrite && h === 'term_over' && <p><Link to="/gremium/amtszeit">{tx('br.council.term.prepare')}</Link></p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
