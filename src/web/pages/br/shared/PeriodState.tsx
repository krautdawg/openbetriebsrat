import { Check } from 'lucide-react';
import type { CasePeriod } from '../../../../shared/br/cases.ts';
import { useText } from '../../../lang/index.ts';
import { useFormat } from '../../../lib/format.ts';

/**
 * Where one period stands, in words: the last day or what is missing, then what silence means. Never says that a deadline
 * is safe; an answer counts only once its arrival is recorded.
 */
export function PeriodState({ period: p }: { period: CasePeriod }) {
  const tx = useText();
  const fmt = useFormat();
  const day = (d: string | null) => (d ? fmt.day(d) : '');
  const arrived = p.state.startsWith('answered');
  const said = p.state === 'unclear' ? (p.actBy ? tx('br.state.unclearBy', { day: day(p.actBy) }) : tx('br.state.unclear')) : tx(`br.state.${p.state}`, { day: day(arrived ? p.answeredOn : p.endsOn) });
  // After a late answer the silent word still holds.
  const over = p.state === 'passed' || p.state === 'answered_late';
  const silent = p.word?.voice === 'silent' && p.word.word !== 'no' && p.state !== 'answered_unclear' ? tx(`br.state.${over ? 'now' : 'then'}.${p.word.word}`) : null;
  return (
    <div className="stand">
      <p className={p.state === 'answered' ? 'ok' : 'tag'}>{p.state === 'answered' && <Check size={20} aria-hidden />}<b>{said}</b></p>
      {p.state === 'unclear' && p.missing.map((m) => <p key={m}>{tx(`br.missing.${m}`)}</p>)}
      {p.endsOn && p.actBy && p.actBy < p.endsOn && !arrived && !over && <p>{tx('br.state.firstCounts', { day: day(p.actBy) })}</p>}
      {p.state === 'answered_unclear' && <p>{tx('br.state.lastDayOpen')}</p>}
      {p.officeHours && <p>{tx('br.state.officeHours')}</p>}
      {silent && <p>{silent}</p>}
      {p.atOnce && !over && !arrived && <p>{tx('br.state.atOnce')}</p>}
    </div>
  );
}
