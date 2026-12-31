import { useState } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { effectivePermissions, User } from '../../../shared/access.ts';
import { fieldLabel, levelLabel, moduleLabel } from '../../lib/labels.ts';
import { useFormat } from '../../lib/format.ts';
import { useText } from '../../lang/index.ts';
import type { Me } from '../../../shared/auth.ts';
import { Sheet } from '../../components/Sheet.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useTitle } from '../../lib/useTitle.ts';
import { appPath } from '../../../shared/appBase.ts';

export const inviteUrl = (token: string) => `${window.location.origin}${appPath('/einladung')}#${token}`;

interface Invite { inviteToken: string; mailed: boolean }

function OneTimeLink({ invite }: { invite: Invite }) {
  const tx = useText();
  const url = inviteUrl(invite.inviteToken);
  return (
    <div className="alert alert-ok" role="status">
      <p style={{ marginBottom: 'var(--s-2)' }}>{invite.mailed ? tx('settings.users.mailed') : tx('settings.users.notMailed')}</p>
      <div className="token-once">{url}</div>
      <button className="btn" style={{ marginTop: 'var(--s-2)' }} onClick={() => void navigator.clipboard?.writeText(url)}>{tx('settings.users.copyLink')}</button>
    </div>
  );
}

export function Users({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('settings.tab.users'));
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      <div className="page-head" style={{ marginBottom: 'var(--s-4)' }}>
        <div><h2>{tx('settings.tab.users')}</h2><p>{tx('settings.users.intro')}</p></div>
        {me.permissions.council === 'write' && <Link className="btn" to="/gremium">{tx('settings.users.toCouncil')}</Link>}
      </div>
      <div className="table-wrap" style={{ marginTop: 'var(--s-4)' }}>
        <table className="table" aria-label={tx('settings.tab.users')}>
          <thead><tr><th scope="col">{tx('settings.users.name')}</th><th scope="col" className="hide-sm">{tx('settings.users.email')}</th><th scope="col">{tx('settings.users.roles')}</th><th scope="col">{tx('settings.users.status')}</th></tr></thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id} data-href tabIndex={0} onClick={() => setOpen(u.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(u.id)}>
                <td className="name">{u.name}</td>
                <td className="hide-sm">{u.email}</td>
                <td>{u.grants.map((g) => g.roleName).join(', ')}</td>
                <td>{u.status === 'disabled' ? <span className="pill">{tx('settings.users.disabled')}</span> : u.invited ? <span className="pill">{tx('settings.users.invited')}</span> : tx('settings.users.active')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <UserSheet user={users.data?.find((u) => u.id === open) ?? null} me={me} onClose={() => setOpen(null)} />
    </>
  );
}

function UserSheet({ user, me, onClose }: { user: User | null; me: Me; onClose: () => void }) {
  const qc = useQueryClient();
  const tx = useText();
  const fmt = useFormat();
  const canWrite = me.permissions.settings === 'write';
  const perms = useQuery({
    queryKey: ['permissions', user?.id, user?.grants],
    queryFn: () => api<z.infer<typeof effectivePermissions>>(`/users/${user!.id}/permissions`),
    enabled: !!user,
  });
  const [error, setError] = useState<string>();
  const [invite, setInvite] = useState<Invite>();

  async function patch(body: unknown) {
    setError(undefined);
    try {
      await api(`/users/${user!.id}`, { method: 'PATCH', body });
      await qc.invalidateQueries({ queryKey: ['users'] });
    } catch (e) {
      setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e));
    }
  }

  return (
    <Sheet title={user?.name ?? tx('settings.users.account')} open={!!user} onClose={() => { setInvite(undefined); onClose(); }}>
      {user && (
        <>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {invite && <OneTimeLink invite={invite} />}
          <section className="sheet-section">
            <p className="muted">{user.email}{user.lastLoginAt && ` · ${tx('settings.users.lastLogin', { date: fmt.dateTime(user.lastLoginAt) })}`} · {user.totpEnabled ? tx('settings.users.mfaOn') : tx('settings.users.mfaOff')}</p>
            {canWrite && (
              <div className="actions-row">
                {user.id !== me.id && <button className="btn" onClick={() => void patch({ status: user.status === 'active' ? 'disabled' : 'active' })}>{user.status === 'active' ? tx('settings.users.block') : tx('settings.users.unblock')}</button>}
                {user.invited && <button className="btn" onClick={async () => setInvite(await api<Invite>(`/users/${user.id}/invite`, { method: 'POST' }))}>{tx('settings.users.newInvite')}</button>}
                {user.totpEnabled && user.id !== me.id && <button className="btn" onClick={async () => { try { await api(`/users/${user.id}/totp/reset`, { method: 'POST' }); setError(undefined); await qc.invalidateQueries({ queryKey: ['users'] }); } catch (e) { setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : String(e)); } }}>{tx('settings.users.resetMfa')}</button>}
              </div>
            )}
          </section>
          <section className="sheet-section" aria-labelledby="eff">
            <h3 id="eff">{tx('settings.users.effective')}</h3>
            <ul className="reasons">
              {perms.data?.reasons.map((r) => <li key={r.roleName}><b>{r.roleName}</b>, {tx(`br.reason.${r.reason}`)}, {r.until ? tx('br.reason.until', { day: fmt.day(r.until) }) : tx('br.reason.open')}</li>)}
            </ul>
            <dl className="facts">
              {perms.data?.modules.filter((m) => m.level !== 'none').map((m) => (
                <div key={m.module} style={{ display: 'contents' }}>
                  <dt>{moduleLabel(tx, m.module)}</dt>
                  <dd>{levelLabel(tx, m.level)}</dd>
                </div>
              ))}
            </dl>
            {perms.data && perms.data.restrictedFields.length > 0 && <p className="meta" style={{ marginTop: 'var(--s-3)' }}>{tx('settings.users.hiddenFields', { fields: perms.data.restrictedFields.map((f) => fieldLabel(tx, f)).join(', ') })}</p>}
          </section>
        </>
      )}
    </Sheet>
  );
}
