import { hash, verify } from 'argon2';
import { randomBytes } from 'node:crypto';
import type { Database, Tx } from '../database/database';
import { ARGON2_OPTIONS } from './password-policy';

/**
 * Participating-service credentials (`service_api_credentials`): a public client id plus a secret
 * that is shown once at issue and stored only as an argon2id hash (rule 3). Used by UC-AGA-07 and
 * (through the future API layer) UC-IAL-03, the only two use cases that accept service credentials.
 */
export interface VerifiedService {
  serviceId: string;
  serviceCode: string;
  credentialId: string;
}

let dummy: Promise<string> | undefined;

/**
 * Returns the service for a valid, unrevoked, unexpired credential of an active service, else
 * null. Unknown client ids still cost one argon2 verification, so timing does not reveal them.
 */
export async function verifyServiceCredential(db: Database | Tx, clientId: string, secret: string): Promise<VerifiedService | null> {
  const row = await db
    .selectFrom('service_api_credentials as c')
    .innerJoin('participating_services as s', 's.id', 'c.service_id')
    .select(['c.id', 'c.secret_hash', 'c.service_id', 's.code', 's.active', 'c.revoked_at', 'c.expires_at'])
    .where('c.client_id', '=', clientId)
    .executeTakeFirst();
  if (!row) {
    dummy ??= hash(randomBytes(32).toString('hex'), ARGON2_OPTIONS);
    await verify(await dummy, secret).catch(() => false);
    return null;
  }
  const ok = await verify(row.secret_hash, secret).catch(() => false);
  const usable = row.active && row.revoked_at === null && (row.expires_at === null || row.expires_at > new Date());
  return ok && usable ? { serviceId: row.service_id, serviceCode: row.code, credentialId: row.id } : null;
}

/**
 * Ops only (C7: no use case issues credentials yet). Creates a credential for an active service and
 * returns the secret exactly once; only its hash is stored.
 */
export async function issueServiceCredential(
  db: Database | Tx,
  serviceCode: string,
  opts: { expiresInDays?: number } = {},
): Promise<{ clientId: string; secret: string; credentialId: string; expiresAt: Date | null }> {
  const service = await db.selectFrom('participating_services').select(['id', 'active']).where('code', '=', serviceCode).executeTakeFirst();
  if (!service?.active) throw new Error(`No active participating service with code ${serviceCode}`);
  const clientId = `${serviceCode.toLowerCase()}-${randomBytes(9).toString('base64url')}`;
  const secret = randomBytes(32).toString('base64url');
  const expiresAt = opts.expiresInDays ? new Date(Date.now() + opts.expiresInDays * 86_400_000) : null;
  const row = await db
    .insertInto('service_api_credentials')
    .values({ service_id: service.id, client_id: clientId, secret_hash: await hash(secret, ARGON2_OPTIONS), expires_at: expiresAt })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { clientId, secret, credentialId: row.id, expiresAt };
}
