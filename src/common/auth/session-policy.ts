/**
 * Session lifetime, shared by sign-in (UC-ASS-03) and the per-request session check.
 *
 * TODO(session-lifetime): INTERIM values; no source fixes them yet. Chosen conservatively
 * (OWASP-style defaults for a staff portal); confirm with the lead developers.
 */
export const SESSION_IDLE_MINUTES = 30;
export const SESSION_ABSOLUTE_HOURS = 8;

/** Sliding the idle expiry costs a write, so do it at most once per this many seconds. */
export const SESSION_TOUCH_INTERVAL_SECONDS = 60;
