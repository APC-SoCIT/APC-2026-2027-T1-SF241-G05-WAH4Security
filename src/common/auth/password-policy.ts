/**
 * Password rules shared by bootstrap, password change (UC-ASS-01) and recovery (UC-ASS-02).
 * TODO(password-policy): INTERIM. No source fixes a policy yet; length-based (NIST SP 800-63B style),
 * no composition rules. Confirm with the lead developers.
 */
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 1024;

/** Hashing parameters live in one place: argon2id (rule 3). */
export const ARGON2_OPTIONS = { type: 2 as const };
