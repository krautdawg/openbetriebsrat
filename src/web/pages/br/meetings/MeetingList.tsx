import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { MeetingDetail, MeetingRow } from '../../../../shared/br/meetings.ts';
import { addDays } from '../../../../shared/dates.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { api, type ApiError } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { invitedOnly } from '../../../lib/nav.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { MeetingForm } from './MeetingForm.tsx';
import { Failure, MeetingState, useAct, useLongDay } from './shared.tsx';

export function MeetingList({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('br.meetings.title'));
  const navigate = useNavigate();
  const guest = invitedOnly(me.permissions);
  const [adding, setAdding] = useState(false);
  const { act, busy, error } = useAct();
  const today = todayLocal();
  const create = async (body: Record<string, unknown>) => {
    const m = await act(() => api<MeetingDetail>('/meetings', { method: 'POST', body }));
    if (m) void navigate(`/sitzungen/${m.id}`);
  };
  return (
    <div className="page">
      <PageHead title={tx('br.meetings.title')} intro={tx(guest ? 'br.guestIntro' : 'br.meetings.intro')}
        actions={me.permissions.meetings === 'write' && !adding && <button className="btn btn-primary" onClick={() => setAdding(true)}>{tx('br.meetings.new')}</button>} />
      {adding && <MeetingForm busy={busy} error={error} onSubmit={(b) => void create(b)} onClose={() => setAdding(false)} />}
      <Rows title={tx('br.meetings.coming')} query={`from=${today}`} empty={tx(guest ? 'br.meetings.noneInvited' : 'br.meetings.noneComing')} />
      {!guest && <Rows title={tx('br.meetings.earlier')} query={`to=${addDays(today, -1)}`} />}
    </div>
  );
}

function Rows({ title, query, empty }: { title: string; query: string; empty?: string }) {
  const tx = useText();
  const long = useLongDay();
  const q = useInfiniteQuery({
    queryKey: ['meetings', query],
    queryFn: ({ pageParam }) => api<{ items: MeetingRow[]; next: string | null }>(`/meetings?${query}${pageParam && `&cursor=${pageParam}`}`),
    initialPageParam: '', getNextPageParam: (last) => last.next ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isPending || (!rows.length && !empty && !q.error)) return null;
  return (
    <section className="section" aria-label={title}>
      <h2>{title}</h2>
      {q.error ? <Failure error={q.error as ApiError} /> : !rows.length ? <p className="muted">{empty}</p> : (
        <ul className="sitzungen">
          {rows.map((m) => (
            <li key={m.id} data-over={m.state === 'cancelled' || undefined}>
              <h3><Link to={`/sitzungen/${m.id}`}>{long(m.heldOn)}</Link></h3>
              <p>{tx('br.meetings.at', { time: m.startsAt })}, {m.place}{m.kind === 'extra' && ` · ${tx('br.meetings.kind.extra')}`}{m.remoteAllowed && ` · ${tx('br.meetings.withVideo')}`}</p>
              <p className="wie"><MeetingState meeting={m} /></p>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && <div className="actions-row"><button className="btn" aria-busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{tx('br.meetings.more')}</button></div>}
    </section>
  );
}
