import { Link } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { useText } from '../../../lang/index.ts';

/** At the foot of the three pages a list can fill; only the chair and the deputy may read one in. */
export function ImportLink({ me }: { me: Me }) {
  const tx = useText();
  return me.permissions.council === 'write' && <p className="section muted">{tx('br.import.link')} <Link to="/einlesen">{tx('br.import.title')}</Link></p>;
}
