import { useCallback, useEffect, useRef, useState } from 'react';
import { apiEnabled } from './api';
import { loadActivity } from './apiSession';
import { useStore } from './store';
import { useToast } from './toast';

/**
 * With the API connected, the Sessions and Audit log screens read the newest sessions and audit records when they open, and again on Refresh.
 * Without the API this does nothing: the screens show the prototype data already in the store.
 */
export function useActivity(): { reload: (announce?: boolean) => Promise<void>; loading: boolean } {
  const { users, dispatch } = useStore();
  const toast = useToast();
  const [loading, setLoading] = useState(apiEnabled);
  const latest = useRef({ users, toast });
  latest.current = { users, toast };

  const reload = useCallback(async (announce = false) => {
    if (!apiEnabled) return;
    setLoading(true);
    const result = await loadActivity(latest.current.users);
    dispatch({ type: 'loadActivity', sessions: result.sessions, audit: result.audit });
    setLoading(false);
    if (result.sessions === null || result.audit === null) latest.current.toast.show('danger', 'Could not refresh', 'Some of this page could not be updated. What you see may be out of date. Try Refresh again in a moment.');
    else if (announce) latest.current.toast.show('info', 'Up to date', 'This page now shows the latest information.');
  }, [dispatch]);

  useEffect(() => { void reload(); }, [reload]);
  return { reload, loading };
}
