/**
 * Sign-in policy values for UC-ASS-03.
 *
 * Decided: decision 11 (CLAUDE.md section 4) and SRS 1.1: 5 failed attempts -> 15-minute lockout,
 * cleared automatically once it elapses.
 */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

export { SESSION_ABSOLUTE_HOURS, SESSION_IDLE_MINUTES } from '../../common/auth/session-policy';

/** Request-size limits: bound argon2 work per request and reject junk early. */
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 1024;
