/**
 * One-time (and re-runnable) setup of the MongoDB audit store.
 *
 *   pnpm ops:mongo-setup           create/update the audit_logs collection, its validator and indexes
 *   pnpm ops:mongo-setup --check   only report whether the app's MONGO_URL user is append-only
 *
 * Setup connects with MONGO_SETUP_URL when set (a user with dbAdmin on the audit database), else
 * MONGO_URL. --check always uses MONGO_URL (the app's own user). Database: MONGO_DB (default
 * wahrden_audit). Connection strings are never printed.
 *
 * Roles: on self-hosted MongoDB this also creates the wahrdenAuditWriter (insert + find) and
 * wahrdenAuditReader (find) roles. MongoDB Atlas does not allow creating roles from a script:
 * create the same custom role in the Atlas UI (Database Access > Custom Roles) and give it to the
 * app's database user. Rule 5: the app's user must never have update, remove or drop.
 */
import { AUDIT_COLLECTION, AUDIT_INDEXES, AUDIT_VALIDATOR } from '../../src/common/audit/audit-document';
import { createMongoClient } from '../../src/common/audit/mongo-client.factory';

const FORBIDDEN = ['update', 'remove', 'dropCollection', 'dropDatabase', 'collMod', 'createIndex', 'dropIndex', 'renameCollectionSameDB'];

async function check(dbName: string): Promise<void> {
  const url = process.env.MONGO_URL;
  if (!url) throw new Error('MONGO_URL is not set (put it in .env)');
  const client = createMongoClient(url, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const status = (await client.db(dbName).command({ connectionStatus: 1, showPrivileges: true })) as {
      authInfo: { authenticatedUsers: unknown[]; authenticatedUserPrivileges?: { resource: { db?: string; collection?: string; anyResource?: boolean; cluster?: boolean }; actions: string[] }[] };
    };
    const privs = status.authInfo.authenticatedUserPrivileges ?? [];
    const applies = (r: { db?: string; collection?: string; anyResource?: boolean }) =>
      r.anyResource || ((r.db === dbName || r.db === '') && (r.collection === AUDIT_COLLECTION || r.collection === ''));
    const actions = new Set(privs.filter((p) => applies(p.resource)).flatMap((p) => p.actions));
    const bad = FORBIDDEN.filter((a) => actions.has(a));
    console.log(`authenticated: ${status.authInfo.authenticatedUsers.length > 0 ? 'yes' : 'no'}`);
    console.log(`insert: ${actions.has('insert') ? 'yes' : 'NO'}, find: ${actions.has('find') ? 'yes' : 'NO'}`);
    if (bad.length) {
      console.log(`NOT append-only: the app user may also ${bad.join(', ')} on ${dbName}.${AUDIT_COLLECTION} (rule 5).`);
      process.exitCode = 1;
    } else if (actions.has('insert') && actions.has('find')) {
      console.log('OK: the app user is append-only (insert + find).');
    } else {
      console.log('The app user is missing insert or find on the audit collection.');
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

async function setup(dbName: string): Promise<void> {
  const url = process.env.MONGO_SETUP_URL || process.env.MONGO_URL;
  if (!url) throw new Error('Set MONGO_SETUP_URL (or MONGO_URL) in .env');
  const client = createMongoClient(url, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    const exists = (await db.listCollections({ name: AUDIT_COLLECTION }, { nameOnly: true }).toArray()).length > 0;
    if (exists) {
      await db.command({ collMod: AUDIT_COLLECTION, validator: AUDIT_VALIDATOR, validationLevel: 'strict', validationAction: 'error' });
      console.log(`${dbName}.${AUDIT_COLLECTION}: validator updated`);
    } else {
      await db.createCollection(AUDIT_COLLECTION, { validator: AUDIT_VALIDATOR, validationLevel: 'strict', validationAction: 'error' });
      console.log(`${dbName}.${AUDIT_COLLECTION}: created with validator`);
    }
    for (const ix of AUDIT_INDEXES) await db.collection(AUDIT_COLLECTION).createIndex(ix.key, { name: ix.name });
    console.log(`${AUDIT_INDEXES.length} indexes in place`);

    for (const [role, actions] of [['wahrdenAuditWriter', ['insert', 'find']], ['wahrdenAuditReader', ['find']]] as const) {
      try {
        const have = (await db.command({ rolesInfo: role })) as { roles: unknown[] };
        if (have.roles.length) {
          console.log(`role ${role}: exists`);
          continue;
        }
        await db.command({ createRole: role, privileges: [{ resource: { db: dbName, collection: AUDIT_COLLECTION }, actions: [...actions] }], roles: [] });
        console.log(`role ${role}: created`);
      } catch (e) {
        console.log(`role ${role}: not created here (${(e as { codeName?: string }).codeName ?? 'not permitted'}). On Atlas, create it in the Atlas UI.`);
      }
    }
  } finally {
    await client.close();
  }
}

const dbName = process.env.MONGO_DB || 'wahrden_audit';
(process.argv.includes('--check') ? check(dbName) : setup(dbName)).catch((e: Error) => {
  console.error(`mongo-setup failed: ${e.name}${'codeName' in e ? ` ${(e as { codeName?: string }).codeName}` : ''}`);
  process.exit(1);
});
