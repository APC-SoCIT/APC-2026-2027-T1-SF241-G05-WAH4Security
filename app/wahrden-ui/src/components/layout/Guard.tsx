'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';
import { ToastRegion } from '../ui/Feedback';
import { canOpen, isAdminRole } from '../../lib/access';
import { apiEnabled, getToken, setSessionLostHandler, setToken, whoAmI } from '../../lib/api';
import { endPortalSession, loadPortal } from '../../lib/apiSession';
import { replaceFacilities } from '../../lib/data';
import { useNavigate, usePath } from '../../lib/router';
import { useStore } from '../../lib/store';
import { NoAccess } from './NoAccess';

/**
 * Wraps every page. It keeps a signed-in person signed in across a reload, sends signed-out visitors to the sign-in page,
 * keeps people without an administrator role out, and puts the navigation around the private pages.
 */
export function Guard({ children }: { children: ReactNode }) {
  const path = usePath();
  const navigate = useNavigate();
  const { signedIn, me, dispatch } = useStore();
  // With the API connected, a page reload keeps the person signed in while the server still accepts their session token.
  // The first render is the same on the server and in the browser (nothing shown), and the effect below settles it.
  const [restoring, setRestoring] = useState(apiEnabled);
  useEffect(() => {
    if (!apiEnabled) return;
    const lost = () => { replaceFacilities([]); dispatch({ type: 'signOut' }); navigate('/signed-out'); };
    if (getToken() === null) { setRestoring(false); setSessionLostHandler(lost); return () => setSessionLostHandler(null); }
    // A stale token on reload just goes to the sign-in page; the "signed out" notice is for a session that ends while someone is working.
    // Healthcare personnel do not use WAHrden: a leftover personnel session is ended instead of restored.
    whoAmI().then(async (who) => { if (who.role === 'Personnel') { await endPortalSession(); throw new Error('no-access'); } return loadPortal(who); }).then((s) => dispatch({ type: 'signIn', scope: s.scope, me: s.me, users: s.users, sessions: s.sessions, audit: s.audit, auditCursor: s.auditCursor, modules: s.modules }))
      .catch(() => setToken(null)).finally(() => { setRestoring(false); setSessionLostHandler(lost); });
    return () => setSessionLostHandler(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);
  const allowed = canOpen(path, me.roleIds);
  const isPublic = path === '/login' || path === '/signed-out';

  // Signed-out visitors go to the sign-in page; signed-in people skip it.
  useEffect(() => {
    if (restoring) return;
    if (!signedIn && !isPublic) navigate('/login');
    else if (signedIn && !isAdminRole(me.roleIds)) { void endPortalSession(); dispatch({ type: 'signOut' }); navigate('/login'); }
    else if (signedIn && path === '/login') navigate('/');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoring, signedIn, isPublic, path, allowed, me.roleIds]);

  // On every page change: move focus to the page heading. (The tab title comes from each route's metadata.)
  useEffect(() => {
    const id = window.requestAnimationFrame(() => document.getElementById('page-title')?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [path]);

  if (restoring || (!signedIn && !isPublic)) return null;
  if (signedIn && !allowed && !isAdminRole(me.roleIds)) return null;

  return (
    <>
      <ErrorBoundary resetKey={path}>
        {isPublic ? children : <AppShell path={path}>{allowed ? children : <NoAccess />}</AppShell>}
      </ErrorBoundary>
      <ToastRegion />
    </>
  );
}
