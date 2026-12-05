/**
 * Sign-in policy values for UC-ASS-03.
 *
 * Decided: decision 11 (CLAUDE.md section 4) and SRS 1.1: 5 failed attempts -> 15-minute lockout,
 * cleared automatically once it elapses.
 */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

/**
 * TODO(session-lifetime): INTERIM values; no source fixes them yet. Chosen conservatively
 * (OWASP-style defaults for a staff portal); confirm with the lead developers.
 */
export const SESSION_IDLE_MINUTES = 30;
export const SESSION_ABSOLUTE_HOURS = 8;

/** Request-size limits: bound argon2 work per request and reject junk early. */
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 1024;
