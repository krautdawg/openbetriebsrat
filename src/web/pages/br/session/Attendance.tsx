import { useState, type FormEvent } from 'react';
import type { Seat, Session } from '../../../../shared/br/session.ts';
import { useText } from '../../../lang/index.ts';
import { roleOf, useSave } from './lib.ts';

type Where = 'room' | 'remote' | 'away';
interface Row { where: Where | null; from: string; until: string; part: boolean }

/** Who is there, for everybody in one table. Nobody counts as present until somebody says so. */
export function Attendance({ s, onDone }: { s: Session; onDone: () => void }) {
  const tx = useText();
  const { busy, error, save } = useSave(s.meetingId);
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(s.attendance.map((a): [string, Row] => [a.participantId, { where: a.present === null ? null : a.present ? a.mode : 'away', from: a.fromItemId ?? '', until: a.untilItemId ?? '', part: !!(a.fromItemId || a.untilItemId) }])));
  const of = (a: Seat): Row => rows[a.participantId] ?? { where: null, from: '', until: '', part: false };
  const set = (a: Seat, change: Partial<Row>) => setRows((r) => ({ ...r, [a.participantId]: { ...of(a), ...change } }));
  const choices: Where[] = s.remoteAllowed || s.attendance.some((a) => a.mode === 'remote') ? ['room', 'remote', 'away'] : ['room', 'away'];
  const open = s.attendance.filter((a) => of(a).where === null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = s.attendance.filter((a) => of(a).where).map((a) => {
      const r = of(a), present = r.where !== 'away';
      return { participantId: a.participantId, present, ...(present && { mode: r.where, fromItemId: r.from || null, untilItemId: r.until || null }) };
    });
    if (await save(`/meetings/${s.meetingId}/attendance`, 'PUT', body, s.version)) onDone();
  }

  const span = (a: Seat, side: 'from' | 'until') => (
    <select className="select" aria-label={tx(`br.session.attendance.${side}Of`, { name: a.name })} value={of(a)[side]} onChange={(e) => set(a, { [side]: e.target.value })}>
      <option value="">{tx(`br.session.attendance.${side}None`)}</option>
      {s.items.map((i) => <option key={i.id} value={i.id}>{tx(`br.session.attendance.${side}Item`, { n: i.position })}</option>)}
    </select>
  );
  return (
    <form className="form" onSubmit={submit}>
      <div>
        <h2>{tx('br.session.attendance.title')}</h2>
        <p className="muted">{tx('br.session.attendance.intro')}</p>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {open.some((a) => !a.declined) && <div><button type="button" className="btn" onClick={() => setRows((r) => ({ ...r, ...Object.fromEntries(open.filter((a) => !a.declined).map((a) => [a.participantId, { ...of(a), where: 'room' as const }])) }))}>{tx('br.session.attendance.all')}</button></div>}
      <table className="table anwesend">
        <thead><tr><th scope="col">{tx('br.session.attendance.name')}</th><th scope="col">{tx('br.session.attendance.where')}</th><th scope="col">{tx('br.session.attendance.span')}</th></tr></thead>
        <tbody>
          {s.attendance.map((a) => (
            <tr key={a.participantId}>
              <th scope="row"><b>{a.name}</b><span>{roleOf(tx, a)}{a.onlyItemId && `, ${tx('br.session.onlyItem', { n: s.items.find((i) => i.id === a.onlyItemId)?.position ?? '' })}`}{a.declined && `, ${tx('br.session.attendance.declined')}`}</span></th>
              <td>
                <fieldset className="wahl">
                  <legend className="sr-only">{a.name}</legend>
                  {choices.map((w) => <label key={w}><input type="radio" name={a.participantId} checked={of(a).where === w} onChange={() => set(a, { where: w })} />{tx(`br.session.attendance.${w}`)}</label>)}
                </fieldset>
              </td>
              <td>{of(a).where && of(a).where !== 'away' && !a.onlyItemId && (of(a).part ? <div className="spanne">{span(a, 'from')}{span(a, 'until')}</div>
                : <button type="button" className="linklike" aria-label={tx('br.session.attendance.partOf', { name: a.name })} onClick={() => set(a, { part: true })}>{tx('br.session.attendance.part')}</button>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="actions-row"><button className="btn btn-primary" aria-busy={busy} disabled={busy || open.length === s.attendance.length}>{tx('br.session.attendance.save')}</button></div>
    </form>
  );
}
