import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Role } from '../../../shared/access.ts';
import { Sheet } from '../../components/Sheet.tsx';
import { api } from '../../lib/api.ts';
import { fieldLabel, levelLabel, moduleLabel } from '../../lib/labels.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { useText } from '../../lang/index.ts';

/** The six roles and what each opens. Nobody hands one out: it follows from mandate, office or invitation. */
export function Roles() {
  const tx = useText();
  useTitle(tx('settings.tab.roles'));
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/roles') });
  const [open, setOpen] = useState<string | null>(null);
  const current = roles.data?.find((r) => r.id === open) ?? null;
  const readable = (r: Role) => Object.entries(r.permissions).filter(([, l]) => l !== 'none');

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div><h2>{tx('settings.tab.roles')}</h2><p>{tx('settings.roles.intro')}</p></div>
      </div>
      <div className="table-wrap">
        <table className="table" aria-label={tx('settings.tab.roles')}>
          <thead><tr><th scope="col">{tx('settings.users.role')}</th><th scope="col" className="hide-sm">{tx('settings.roles.writesIn')}</th></tr></thead>
          <tbody>
            {roles.data?.map((r) => (
              <tr key={r.id} data-href tabIndex={0} onClick={() => setOpen(r.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(r.id)}>
                <td className="name">{r.name}</td>
                <td className="hide-sm muted">{readable(r).length === 0 ? tx('settings.roles.invitedOnly') : readable(r).filter(([, l]) => l === 'write').map(([m]) => moduleLabel(tx, m)).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Sheet title={current?.name ?? tx('settings.users.role')} open={!!current} onClose={() => setOpen(null)}>
        {current && (readable(current).length === 0 ? <p>{tx('settings.roles.invitedOnly')}</p> : (
          <dl className="facts">
            {readable(current).map(([m, l]) => <div key={m} style={{ display: 'contents' }}><dt>{moduleLabel(tx, m)}</dt><dd>{levelLabel(tx, l)}</dd></div>)}
            {current.restrictedFields.length > 0 && <><dt>{tx('settings.roles.hiddenFields')}</dt><dd>{current.restrictedFields.map((f) => fieldLabel(tx, f)).join(', ')}</dd></>}
          </dl>
        ))}
      </Sheet>
    </>
  );
}
