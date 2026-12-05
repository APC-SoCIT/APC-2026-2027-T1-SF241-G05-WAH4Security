import { createHash, randomBytes } from 'node:crypto';

/**
 * Session tokens are 256 random bits, handed to the client exactly once. Only their SHA-256 is
 * stored (`user_sessions.token_hash`, rule 3). A fast hash is appropriate here because the
 * token itself has full entropy; slow KDFs are for low-entropy secrets such as passwords.
 */
export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashSessionToken(token) };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
