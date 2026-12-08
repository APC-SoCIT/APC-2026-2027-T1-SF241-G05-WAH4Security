import { useCallback, useEffect, useRef, useState } from 'react';
import { apiEnabled } from './api';
import { loadActivity, loadOlderAudit } from './apiSession';
import { useStore } from './store';
import { useToast } from './toast';

/** How long the data read at sign-in or the last visit counts as fresh. Reading the audit log is itself recorded in it, so the page does not re-read it on every visit. */
const FRESH_MS = 30_000;

/**
 * With the API connected, the Sessions screen reads the live sessions and the Audit log screen reads the newest audit records when it opens
 * (the audit log only when the data is older than 30 seconds), and again on Refresh. Without the API this does nothing: the screens show
 * the prototype data already in the store.
 */
export function useActivity(kind: 'sessions' | 'audit'): { reload: (announce?: boolean) => Promise<void>; loadMore: () => Promise<void>; loading: boolean } {
  const { users, lastUpdated, auditCursor, dispatch } = useStore();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const latest = useRef({ users, toast, auditCursor });
  latest.current = { users, toast, auditCursor };
  const startedFresh = useRef(Date.now() - Date.parse(lastUpdated) < FRESH_MS);

  const reload = useCallback(async (announce = false) => {
    if (!apiEnabled) return;
    setLoading(true);
    const result = await loadActivity(latest.current.users, { sessions: kind === 'sessions', audit: kind === 'audit' });
    dispatch({ type: 'loadActivity', sessions: result.sessions, audit: result.audit, auditCursor: result.auditCursor });
    setLoading(false);
    if (result.failed) latest.current.toast.show('danger', 'Could not refresh', 'This page could not be updated. What you see may be out of date. Try Refresh again in a moment.');
    else if (announce) latest.current.toast.show('info', 'Up to date', 'This page now shows the latest information.');
  }, [dispatch, kind]);

  const loadMore = useCallback(async () => {
    const cursor = latest.current.auditCursor;
    if (!apiEnabled || !cursor) return;
    setLoading(true);
    try {
      const more = await loadOlderAudit(latest.current.users, cursor);
      dispatch({ type: 'appendAudit', audit: more.audit, auditCursor: more.auditCursor });
    } catch {
      latest.current.toast.show('danger', 'Could not load older events', 'Try again in a moment.');
    }
    setLoading(false);
  }, [dispatch]);

  useEffect(() => { if (!(kind === 'audit' && startedFresh.current)) void reload(); }, [reload, kind]);
  return { reload, loadMore, loading };
}
