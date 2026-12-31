import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CaseDetail } from '../../../../shared/br/cases.ts';
import type { MeetingRow } from '../../../../shared/br/meetings.ts';
import type { Resolution } from '../../../../shared/br/session.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { Field } from '../../../components/Field.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { useFormat } from '../../../lib/format.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { ImportLink } from '../shared/ImportLink.tsx';
import { ResolutionBlock } from './Resolution.tsx';
import './session.css';

export { Minutes } from './Session.tsx';

/** /beschluesse: own resolutions and the ones taken over from a list, newest first. */
export function Resolutions({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.session.title'));
  const [q, setQ] = useState({ topic: '', year: '' });
  const query = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
  const list = useInfiniteQuery({
    queryKey: ['resolutions', query.toString()], initialPageParam: '',
    queryFn: ({ pageParam }) => api<{ items: Resolution[]; next: string | null }>(`/resolutions?${query}${pageParam && `&cursor=${pageParam}`}`),
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const items = list.data?.pages.flatMap((p) => p.items);
  return (
    <div className="page">
      <PageHead title={tx('br.session.title')} intro={tx('br.session.list.intro')} />
      <form className="form-row suche" role="search" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setQ({ topic: String(f.get('topic')).trim(), year: String(f.get('year')) }); }}>
        <Field label={tx('br.session.list.topic')} name="topic" type="search" maxLength={120} />
        <Field label={tx('br.session.list.year')} name="year" type="number" min={1950} max={2200} inputMode="numeric" />
        <button className="btn">{tx('br.session.list.search')}</button>
      </form>
      {list.isError && <p className="alert alert-error" role="alert">{tx('br.session.loadFailed')}</p>}
      {items?.length === 0 && <p>{tx(query.size ? 'br.session.list.noHit' : 'br.session.list.empty')}</p>}
      {items && items.length > 0 && <ul className="beschluesse">{items.map((r) => (
        <li key={r.id}><ResolutionBlock r={r} head={r.topic && <h2>{r.meetingId ? <Link to={`/sitzungen/${r.meetingId}/protokoll`}>{r.topic}</Link> : r.topic}</h2>} /></li>
      ))}</ul>}
      {list.hasNextPage && <div className="actions-row"><button type="button" className="btn" aria-busy={list.isFetchingNextPage} disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tx('br.session.list.more')}</button></div>}
      <ImportLink me={me} />
    </div>
  );
}

/** On the page of a meeting: open the session, go on with it, or read its minutes. */
export function SessionLink({ meeting: m }: { meeting: MeetingRow }) {
  const tx = useText();
  const key = m.state === 'open' ? 'open' : m.state === 'signed' ? 'signed' : m.state === 'invited' && m.heldOn <= todayLocal() ? 'invited' : null;
  return key && <Link className="btn" to={`/sitzungen/${m.id}/protokoll`}>{tx(`br.session.link.${key}`)}</Link>;
}

/** On the page of a case: one resolution with number, day, result and suspension. */
export function ResolutionLine({ resolution: r }: { resolution: CaseDetail['resolutions'][number] }) {
  const tx = useText();
  const fmt = useFormat();
  return <p>{tx('br.session.resolution', { number: r.number })}, {fmt.day(r.heldOn)}: <b>{tx(r.adopted ? 'br.session.adopted' : 'br.session.rejected')}</b>{r.suspendedOn && ` ${tx('br.session.line.suspended', { day: fmt.day(r.suspendedOn) })}`}{r.replaced && ` ${tx('br.session.line.replaced')}`}</p>;
}
