import { useState, type ReactNode } from 'react';
import { canOpen, isAdminRole } from '../../lib/access';
import { Icon, type IconName } from '../../lib/icons';
import { navigate } from '../../lib/router';
import { useStore } from '../../lib/store';
import { Alert } from '../ui/Feedback';
import { Chip } from '../ui/Chip';
import { DropdownMenu } from '../ui/Menu';
import { Avatar } from '../ui/Surface';
import { endPortalSession } from '../../lib/apiSession';
import { ComfortPanel } from '../kit/ComfortPanel';
import { scopeLabel } from '../kit/ScopeSwitcher';
import { BrandMark } from './BrandMark';

interface NavDef { href: string; match: string; label: string; icon: IconName; countKey?: 'approvals'; personnelOnly?: boolean }

/** Data-driven navigation. In production each role fills this list; the shell never changes. Keep one-word labels. */
const NAV: NavDef[] = [
  { href: '/', match: '/', label: 'Home', icon: 'home' },
  { href: '/modules', match: '/modules', label: 'Modules', icon: 'modules' },
  { href: '/access/users', match: '/access', label: 'Access', icon: 'people' },
  { href: '/approvals', match: '/approvals', label: 'Approvals', icon: 'approvals', countKey: 'approvals' },
  { href: '/more', match: '/more', label: 'More', icon: 'menu' },
  { href: '/portal', match: '/portal', label: 'Portal', icon: 'home', personnelOnly: true },
];

function isActive(path: string, item: NavDef): boolean {
  if (item.match === '/') return path === '/';
  if (item.match === '/more') return ['/more', '/sessions', '/audit', '/analytics', '/reports', '/settings', '/portal'].includes(path);
  return path === item.match || path.startsWith(`${item.match}/`);
}

export function AppShell({ path, children }: { path: string; children: ReactNode }) {
  const { scope, requests, dispatch, me, sample } = useStore();
  const [comfortOpen, setComfortOpen] = useState(false);
  const waiting = requests.filter((r) => r.status === 'pending').length;
  const items = NAV.filter((i) => (i.personnelOnly ? !isAdminRole(me.roleIds) : canOpen(i.href, me.roleIds)));

  const signOut = () => { void endPortalSession(); dispatch({ type: 'signOut' }); navigate('/login'); };
  const accountItems = [
    { label: 'Display and comfort', icon: 'textSize' as const, onSelect: () => setComfortOpen(true) },
    { label: 'Sign out', icon: 'signOut' as const, onSelect: signOut, danger: true },
  ];

  return (
    <div className="wah-shell">
      <a className="wah-skip-link" href="#main">Skip to main content</a>

      <header className="wah-topbar">
        <BrandMark size={40} />
        <span className="wah-topbar__title">WAHrden</span>
        <button type="button" className="wah-btn wah-btn--ghost" onClick={() => setComfortOpen(true)}>Display</button>
        <DropdownMenu
          triggerClassName="wah-iconbtn" triggerLabel="Account menu" trigger={<Avatar name={me.name} />}
          items={accountItems} heading={me.name}
        />
      </header>

      <aside className="wah-sidebar" aria-label="Side">
        <div className="wah-sidebar__brand">
          <BrandMark size={40} />
          WAHrden
        </div>
        <p className="wah-caption">{scopeLabel(scope)}</p>
        <nav className="wah-sidebar__nav" aria-label="Main">
          {items.map((item) => (
            <a key={item.href} className="wah-sidenav" href={`#${item.href}`} aria-current={isActive(path, item) ? 'page' : undefined}>
              <Icon name={item.icon} />
              <span className="wah-sidenav__label">{item.label}</span>
              {item.countKey === 'approvals' && waiting > 0 ? <Chip tone="warning" icon="time">{`${waiting} waiting`}</Chip> : null}
            </a>
          ))}
        </nav>
        <div className="wah-sidebar__foot">
          <button type="button" className="wah-sidenav" onClick={() => setComfortOpen(true)}>
            <Icon name="textSize" />
            <span className="wah-sidenav__label">Display and comfort</span>
          </button>
          <DropdownMenu
            placement="up" triggerClassName="wah-btn wah-btn--secondary wah-btn--block" triggerLabel="Account menu"
            trigger={<><Avatar name={me.name} size="sm" /><span style={{ flex: 1, textAlign: 'left' }}>{me.name}</span><Icon name="down" /></>}
            items={accountItems}
          />
        </div>
      </aside>

      <main id="main" className="wah-shell__main" tabIndex={-1}>
        <div className="wah-page">
          {sample && <Alert tone="warning" title="Sample data">Everything here is made up. Nothing is read from or saved to the server. Sign out to return to the real sign-in.</Alert>}
          {children}
        </div>
      </main>

      <nav className="wah-bottomnav" aria-label="Main">
        {items.map((item) => (
          <a key={item.href} className="wah-navitem" href={`#${item.href}`} aria-current={isActive(path, item) ? 'page' : undefined}>
            <Icon name={item.icon} />
            {item.label}
            {item.countKey === 'approvals' && waiting > 0 ? (
              <span className="wah-navitem__count"><Chip tone="warning">{String(waiting)}<span className="wah-sr-only"> waiting</span></Chip></span>
            ) : null}
          </a>
        ))}
      </nav>

      <ComfortPanel open={comfortOpen} onClose={() => setComfortOpen(false)} />
    </div>
  );
}
