import { Link } from 'react-router';
import type { CaseRow } from '../../../../shared/br/cases.ts';
import { type CaseKind, KINDS_102, KINDS_99 } from '../../../../shared/br/common.ts';
import { useText } from '../../../lang/index.ts';

const has = (list: readonly string[], k: CaseKind) => list.includes(k);
export const paragraphKey = (k: CaseKind) => (has(KINDS_99, k) ? 'br.paragraph.99' : has(KINDS_102, k) ? 'br.paragraph.102' : k === 'protected_person' ? 'br.paragraph.103' : 'br.paragraph.other');

/** A case in a list: kind, number, paragraph and initials. The name stays behind the case, where every look is recorded. */
export function CaseRef({ row }: { row: Pick<CaseRow, 'id' | 'number' | 'kind' | 'initials'> }) {
  const tx = useText();
  return (
    <div className="was">
      <h3><Link to={`/anfragen/${row.id}`}>{tx(`br.kind.${row.kind}`)}</Link></h3>
      <p className="nr">
        {tx('br.case.ref', { number: row.number })}, {tx(paragraphKey(row.kind))}
        {row.initials && <>, <abbr title={tx('br.case.initials', { initials: row.initials })}>{row.initials}</abbr></>}
      </p>
    </div>
  );
}
