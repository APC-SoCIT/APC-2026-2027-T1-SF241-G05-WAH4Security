import { useCallback, useEffect, useRef, useState } from 'react';
import { apiEnabled } from './api';
import { loadActivity, loadOlderAudit } from './apiSession';
import { useStore } from './store';
import { useToast } from './toast';

/**
 * With the API connected, the Sessions screen reads the live sessions and the Audit log screen reads the newest audit records when it opens
 * and again on Refresh. Every visit reads again, so the newest actions are never hidden behind data read earlier (each read is itself one Review event in the log). Without the API this does nothing: the screens show
 * the prototype data already in the store.
 */
export function useActivity(kind: 'sessions' | 'audit'): { reload: (announce?: boolean) => Promise<void>; loadMore: () => Promise<void>; loading: boolean } {
  const { users, auditCursor, dispatch } = useStore();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const latest = useRef({ users, toast, auditCursor });
  latest.current = { users, toast, auditCursor };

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

  useEffect(() => { void reload(); }, [reload]);
  return { reload, loadMore, loading };
}
