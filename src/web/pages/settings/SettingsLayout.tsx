import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { ADMIN_ROLE, type Me } from '../../../shared/auth.ts';
import { PageHead } from '../../components/PageHead.tsx';
import { webExtension } from '../../extensions.ts';
import { useText } from '../../lang/index.ts';

export function SettingsLayout({ me }: { me: Me }) {
  const tx = useText();
  const { pathname } = useLocation();
  // On a phone the row scrolls sideways: bring the open tab into it.
  useEffect(() => { void document.querySelector('.subnav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [pathname]);
  const tabs = [
    { to: '/einstellungen', label: tx('settings.tab.organization'), show: true },
    { to: '/einstellungen/betriebsrat', label: tx('br.settings.title'), show: me.permissions.council !== 'none' },
    { to: '/einstellungen/sicherheit', label: tx('settings.tab.security'), show: true },
    { to: '/einstellungen/email', label: tx('settings.tab.mail'), show: me.permissions.communication !== 'none' },
    { to: '/einstellungen/felder', label: tx('settings.tab.fields'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/loeschen', label: tx('br.retention.title'), show: me.permissions.cases !== 'none' },
    { to: '/einstellungen/datenschutz', label: tx('settings.tab.privacy'), show: me.permissions.persons !== 'none' },
    { to: '/einstellungen/zugaenge', label: tx('settings.tab.users'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/rollen', label: tx('settings.tab.roles'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/api', label: tx('settings.tab.api'), show: me.permissions.api !== 'none' },
    { to: '/einstellungen/agenten', label: tx('agents.title'), show: me.permissions.meetings !== 'none' },
    { to: '/einstellungen/webhooks', label: tx('settings.tab.webhooks'), show: me.permissions.api === 'write' && me.permissions.settings === 'write' },
    { to: '/einstellungen/export', label: tx('settings.tab.export'), show: me.roles.includes(ADMIN_ROLE) },
    { to: '/einstellungen/protokoll', label: tx('settings.tab.audit'), show: me.permissions.audit !== 'none' },
  ];
  return (
    <div className="page">
      <PageHead title={tx('settings.title')} />
      <nav className="subnav subnav-wrap" aria-label={tx('settings.title')}>
        {tabs.filter((t) => t.show && !webExtension.hiddenSettings.includes(t.to)).map((t) => <NavLink key={t.to} to={t.to} end>{t.label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
