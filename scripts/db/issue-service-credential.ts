/**
 * Ops only (C7): issues a service credential for a participating app (WAH4C, WAH4H, WAH4PCE).
 *
 *   pnpm ops:issue-service-credential WAH4C [expiresInDays]
 *
 * Prints the client id and the secret ONCE. Only the argon2id hash of the secret is stored, so a
 * lost secret cannot be recovered: issue a new credential instead. Hand the secret to the app team
 * over a secure channel; never paste it into tickets, chats or logs.
 */
import { createDatabase } from '../../src/common/database/database';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';

async function main(): Promise<void> {
  const [serviceCode, days] = process.argv.slice(2);
  if (!serviceCode) throw new Error('usage: pnpm ops:issue-service-credential <SERVICE_CODE> [expiresInDays]');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createDatabase(url, { max: 1 });
  try {
    const c = await issueServiceCredential(db, serviceCode.toUpperCase(), { expiresInDays: days ? Number(days) : undefined });
    console.log(`Service credential issued for ${serviceCode.toUpperCase()} (stored hashed; this is the only time the secret is shown).`);
    console.log(`client_id:     ${c.clientId}`);
    console.log(`client_secret: ${c.secret}`);
    console.log(`expires_at:    ${c.expiresAt ? c.expiresAt.toISOString() : 'never'}`);
  } finally {
    await db.destroy();
  }
}

main().catch((e: Error) => {
  console.error(`issue-service-credential failed: ${e.message}`);
  process.exit(1);
});
