import { useEffect, useState, type ReactNode } from 'react';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { ToastRegion } from './components/ui/Feedback';
import { canOpen, isAdminRole } from './lib/access';
import { apiEnabled, getToken, setSessionLostHandler, setToken, whoAmI } from './lib/api';
import { endPortalSession, loadPortal } from './lib/apiSession';
import { replaceFacilities } from './lib/data';
import { navigate, usePath } from './lib/router';
import { useStore } from './lib/store';
import { Approvals } from './pages/Approvals';
import { Dashboard } from './pages/Dashboard';
import { Facilities } from './pages/Facilities';
import { Analytics, Reports, Settings } from './pages/Insights';
import { Login, SignedOut } from './pages/Login';
import { ModuleAssignment, Modules } from './pages/Modules';
import { AuditLog, More, Sessions } from './pages/More';
import { Roles } from './pages/Roles';
import { Users } from './pages/Users';

const TITLES: Record<string, string> = {
  '/': 'Command center', '/modules': 'Module governance', '/modules/assignment': 'Module assignment', '/access/facilities': 'Facility governance', '/analytics': 'Analytics', '/reports': 'Reports', '/settings': 'System settings', '/access/users': 'Identity governance', '/access/roles': 'Roles and permissions',
  '/approvals': 'Access review', '/more': 'More', '/sessions': 'Session monitoring', '/audit': 'Audit log explorer', '/login': 'Sign in', '/signed-out': 'Signed out',
};

function NoAccess() {
  return (
    <div className="wah-stack">
      <h1 id="page-title" tabIndex={-1}>You do not have access to this page</h1>
      <p className="wah-caption">Your role can open the people, facilities, sessions and audit log of your own group. Decisions about approvals, modules, roles and reports are made by a Super Admin.</p>
      <a className="wah-btn wah-btn--primary" href="#/">Go to the overview</a>
    </div>
  );
}

function Page({ path }: { path: string }): ReactNode {
  switch (path) {
    case '/': return <Dashboard />;
    case '/modules': return <Modules />;
    case '/modules/assignment': return <ModuleAssignment />;
    case '/access/facilities': return <Facilities />;
    case '/analytics': return <Analytics />;
    case '/reports': return <Reports />;
    case '/settings': return <Settings />;
    case '/access':
    case '/access/users': return <Users />;
    case '/access/roles': return <Roles />;
    case '/approvals': return <Approvals />;
    case '/more': return <More />;
    case '/sessions': return <Sessions />;
    case '/audit': return <AuditLog />;
    default:
      return (
        <div className="wah-stack">
          <h1 id="page-title" tabIndex={-1}>We could not find that page</h1>
          <p className="wah-caption">The link may be old. Go back to the overview to continue.</p>
          <a className="wah-btn wah-btn--primary" href="#/">Go to the overview</a>
        </div>
      );
  }
}

export function App() {
  const path = usePath();
  const { signedIn, me, dispatch } = useStore();
  // With the API connected, a page reload keeps the person signed in while the server still accepts their session token.
  const [restoring, setRestoring] = useState(apiEnabled && getToken() !== null);
  useEffect(() => {
    if (!apiEnabled) return;
    const lost = () => { replaceFacilities([]); dispatch({ type: 'signOut' }); navigate('/signed-out'); };
    if (getToken() === null) { setSessionLostHandler(lost); return () => setSessionLostHandler(null); }
    // A stale token on reload just goes to the sign-in page; the "signed out" notice is for a session that ends while someone is working.
    // Healthcare personnel do not use WAHrden: a leftover personnel session is ended instead of restored.
    whoAmI().then(async (who) => { if (who.role === 'Personnel') { await endPortalSession(); throw new Error('no-access'); } return loadPortal(who); }).then((s) => dispatch({ type: 'signIn', scope: s.scope, me: s.me, users: s.users, sessions: s.sessions, audit: s.audit, auditCursor: s.auditCursor, modules: s.modules }))
      .catch(() => setToken(null)).finally(() => { setRestoring(false); setSessionLostHandler(lost); });
    return () => setSessionLostHandler(null);
  }, [dispatch]);
  const allowed = canOpen(path, me.roleIds);
  const isPublic = path === '/login' || path === '/signed-out';

  // Signed-out visitors go to the sign-in page; signed-in people skip it.
  useEffect(() => {
    if (restoring) return;
    if (!signedIn && !isPublic) navigate('/login');
    else if (signedIn && !isAdminRole(me.roleIds)) { void endPortalSession(); dispatch({ type: 'signOut' }); navigate('/login'); }
    else if (signedIn && path === '/login') navigate('/');
  }, [restoring, signedIn, isPublic, path, allowed, me.roleIds]);

  // On every page change: move focus to the page heading and update the tab title.
  useEffect(() => {
    document.title = `${TITLES[path] ?? 'Page not found'} · WAHrden`;
    const id = window.requestAnimationFrame(() => document.getElementById('page-title')?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [path]);

  if (restoring || (!signedIn && !isPublic)) return null;
  if (signedIn && !allowed && !isAdminRole(me.roleIds)) return null;

  return (
    <>
      <ErrorBoundary resetKey={path}>
        {isPublic ? (path === '/signed-out' ? <SignedOut /> : <Login />) : <AppShell path={path}>{allowed ? <Page path={path} /> : <NoAccess />}</AppShell>}
      </ErrorBoundary>
      <ToastRegion />
    </>
  );
}
