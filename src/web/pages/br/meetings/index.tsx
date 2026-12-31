import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import type { CheckList, MeetingRow } from '../../../../shared/br/meetings.ts';
import { useText } from '../../../lang/index.ts';
import { api } from '../../../lib/api.ts';
import { todayLocal } from '../../../lib/hooks.ts';
import { MeetingList } from './MeetingList.tsx';
import { MeetingPage } from './MeetingPage.tsx';
import { joined, useLongDay } from './shared.tsx';
import './meetings.css';

/** /sitzungen/:id? ; stand-ins and guests get here too, for the meetings they are invited to. */
export function Meetings({ me }: { me: Me }) {
  const { id } = useParams();
  return id ? <MeetingPage key={id} me={me} id={id} /> : <MeetingList me={me} />;
}

/** Overview: the next meeting with its gaps; for stand-ins and guests their own next one. */
export function NextMeeting({ me }: { me: Me }) {
  const tx = useText();
  const long = useLongDay();
  const canRead = me.permissions.meetings !== 'none';
  const list = useQuery({ queryKey: ['meetings', 'next'], queryFn: () => api<{ items: MeetingRow[] }>(`/meetings?from=${todayLocal()}&limit=20`), retry: false });
  const next = list.data?.items.find((m) => m.state !== 'cancelled' && m.state !== 'draft');
  const checks = useQuery({ queryKey: ['meeting-checks', next?.id], queryFn: () => api<CheckList>(`/meetings/${next!.id}/checks`), enabled: canRead && !!next });
  if (!list.data) return null;
  return (
    <section className="section" aria-labelledby="next-meeting">
      <h2 id="next-meeting">{tx('br.meetings.next')}</h2>
      {!next ? <p className="muted">{tx(canRead ? 'br.meetings.noneComing' : 'br.meetings.noneInvited')}</p> : (
        <div className="naechste">
          <h3><Link to={`/sitzungen/${next.id}`}>{long(next.heldOn)}</Link></h3>
          <p>{tx('br.meetings.at', { time: next.startsAt })}, {next.place}</p>
          {checks.data && (checks.data.complete ? <p className="muted">{tx('br.meetings.complete')}</p> : <ul className="luecken">{checks.data.gaps.map((g, k) => <li key={`${g.key}-${k}`}>{joined(g.text)}</li>)}</ul>)}
        </div>
      )}
    </section>
  );
}
