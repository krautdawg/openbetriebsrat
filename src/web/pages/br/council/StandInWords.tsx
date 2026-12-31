import type { StandInProposal } from '../../../../shared/br/standIn.ts';
import { useText } from '../../../lang/index.ts';

/** Who follows and why, or why the council decides by itself. For moving up here, and for the invitation of a stand-in (l3). */
export function StandInWords({ proposal: p }: { proposal: StandInProposal }) {
  const tx = useText();
  return (
    <div className="stand">
      {p.candidate && <p><b>{tx('br.council.standIn.candidate', { name: p.candidate.name })}</b></p>}
      {p.candidate && <p>{tx(`br.council.standIn.${p.candidate.rule}`)}</p>}
      {p.byHand && <p><b>{tx('br.council.standIn.byHand')}</b></p>}
      {p.byHand && <p>{tx(`br.council.standIn.${p.byHand}`)}</p>}
      {!p.candidate && !p.byHand && <p><b>{tx('br.council.standIn.nobody')}</b></p>}
      {p.passedOver.map((x) => <p key={x.mandateId}>{tx(`br.council.standIn.${x.why}`, { name: x.name })}</p>)}
    </div>
  );
}
