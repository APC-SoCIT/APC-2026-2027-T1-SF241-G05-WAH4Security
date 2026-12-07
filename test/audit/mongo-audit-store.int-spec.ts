/**
 * MongoDB audit store: direct writer, outbox relay, append-only app user, validator, OSO reading
 * MongoDB, and UC-AGA-07 failing closed when MongoDB is unreachable.
 * Needs mongod (see test/support/global-setup.ts); skipped when it is not installed.
 */
import { randomBytes } from 'node:crypto';
import type { Db, MongoClient } from 'mongodb';
import { AuthorizationService } from '../../src/aga/rta/authorization.service';
import { AUDIT_COLLECTION, AUDIT_INDEXES, AUDIT_VALIDATOR, type AuditDocument } from '../../src/common/audit/audit-document';
import { createMongoClient } from '../../src/common/audit/mongo-client.factory';
import { outboxDocumentId, OutboxRelay } from '../../src/common/audit/outbox-relay';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';
import { newSessionToken } from '../../src/common/auth/session-token';
import { AuthorizationDecision } from '../../src/common/authorization-decision';
import { DATABASE, type Database } from '../../src/common/database/database';
import { ModuleAvailabilityService } from '../../src/fmg/mag/module-availability.service';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { OperationalReportService } from '../../src/oso/operational-report.service';
import { OversightReviewService } from '../../src/oso/oversight-review.service';
import { freePort } from '../support/infra';
import { expectUseCaseError, facilityForm, type Harness, startHarness } from '../support/use-case-harness';

const mongo = process.env.TEST_MONGO_ROOT_URL ? describe : describe.skip;

mongo('MongoDB audit store (integration)', () => {
  const dbName = `wahrden_audit_test_${randomBytes(4).toString('hex')}`;
  const appUser = 'wahrden_app';
  const appPassword = randomBytes(18).toString('base64url');
  let root: MongoClient;
  let rootDb: Db;
  let h: Harness;
  let relay: OutboxRelay;

  const docs = () => rootDb.collection<AuditDocument>(AUDIT_COLLECTION);

  beforeAll(async () => {
    root = await createMongoClient(process.env.TEST_MONGO_ROOT_URL!).connect();
    rootDb = root.db(dbName);
    await rootDb.createCollection(AUDIT_COLLECTION, { validator: AUDIT_VALIDATOR, validationLevel: 'strict', validationAction: 'error' });
    for (const ix of AUDIT_INDEXES) await docs().createIndex(ix.key, { name: ix.name });
    // The app's user: insert + find on audit_logs only (rule 5), as on Atlas.
    await rootDb.command({ createRole: 'wahrdenAuditWriter', privileges: [{ resource: { db: dbName, collection: AUDIT_COLLECTION }, actions: ['insert', 'find'] }], roles: [] });
    await rootDb.command({ createUser: appUser, pwd: appPassword, roles: [{ role: 'wahrdenAuditWriter', db: dbName }] });
    const port = process.env.TEST_MONGO_PORT!;
    h = await startHarness([], {
      realAuditSink: true,
      env: { MONGO_URL: `mongodb://${appUser}:${encodeURIComponent(appPassword)}@127.0.0.1:${port}/?authSource=${dbName}&directConnection=true`, MONGO_DB: dbName },
    });
    relay = h.get(OutboxRelay);
  });
  afterAll(async () => {
    await h?.close();
    await root?.close();
  });

  it('writes Denied records straight to MongoDB in the team schema', async () => {
    const fa = await h.fx.facilityAdmin();
    await expectUseCaseError(h.get(FacilityOnboardingService).onboardHealthcareFacility(fa, { ...facilityForm(), code: 'MDB-X', name: 'X' }), 'Forbidden');
    const d = await docs().findOne({ use_case_code: 'UC-FMG-01', outcome: 'Denied', actor_user_id: fa.userId });
    expect(d).toMatchObject({ actor_type: 'User', external_service_actor: null, action_type: 'OnboardHealthcareFacility', reason_code: 'WrongActor', source: 'direct' });
    expect(d!.created_at).toBeInstanceOf(Date);
  });

  it('relays Success records from the outbox exactly once, even after a crash between insert and mark', async () => {
    const c = await h.fx.central();
    const f = await h.get(FacilityOnboardingService).onboardHealthcareFacility(c, { ...facilityForm(), code: 'MDB-R1', name: 'Relayed' });
    const row = (await h.pg.query(`SELECT id FROM outbox_events WHERE aggregate_id = $1`, [f.facilityId])).rows[0];
    const r1 = await relay.relayOnce();
    expect(r1.published).toBeGreaterThanOrEqual(1);
    const doc = await docs().findOne({ _id: outboxDocumentId(row.id) });
    expect(doc).toMatchObject({ use_case_code: 'UC-FMG-01', outcome: 'Success', source: 'outbox', affected_resource_id: f.facilityId });
    expect((await h.pg.query(`SELECT published_at FROM outbox_events WHERE id = $1`, [row.id])).rows[0].published_at).not.toBeNull();
    expect(await relay.relayOnce()).toEqual({ published: 0, failed: 0 });

    // Crash simulation: the document exists but the row was never marked.
    await h.pg.query(`UPDATE outbox_events SET published_at = NULL WHERE id = $1`, [row.id]);
    expect((await relay.relayOnce()).published).toBe(1);
    expect(await docs().countDocuments({ _id: outboxDocumentId(row.id) })).toBe(1);
  });

  it('relays ops-script outbox records (no use case, System actor)', async () => {
    const id = (
      await h.pg.query(
        `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload) VALUES ('user', NULL, 'BootstrapCentralAdmin', $1) RETURNING id`,
        [JSON.stringify({ useCase: null, source: 'ops:bootstrap', action: 'BootstrapCentralAdmin', outcome: 'Success', actor: { type: 'System' }, target: { type: 'user', id: null }, before: null, after: { ok: true } })],
      )
    ).rows[0].id;
    await relay.relayOnce();
    expect(await docs().findOne({ _id: outboxDocumentId(id) })).toMatchObject({
      use_case_code: null,
      actor_type: 'System',
      affected_resource_details: { ops_script: 'ops:bootstrap' },
    });
  });

  it('resumes writing after the driver closed the client (MongoDB came back)', async () => {
    const store = relay['store'];
    await store.client!.close();
    const fa = await h.fx.facilityAdmin();
    await expectUseCaseError(h.get(FacilityOnboardingService).onboardHealthcareFacility(fa, { ...facilityForm(), code: 'MDB-R', name: 'R' }), 'Forbidden');
    expect(await docs().countDocuments({ use_case_code: 'UC-FMG-01', actor_user_id: fa.userId })).toBe(1);
  });

  it('the app user is append-only: no update, no delete', async () => {
    const app = await h.get(OutboxRelay)['store'].collection();
    await expect(app.updateOne({}, { $set: { outcome: 'Success' } })).rejects.toThrow(/not authorized/i);
    await expect(app.deleteOne({})).rejects.toThrow(/not authorized/i);
  });

  it('the validator rejects malformed documents', async () => {
    const base = {
      actor_type: 'User', actor_user_id: null, external_service_actor: null, use_case_code: 'UC-IAL-01', action_type: 'X', affected_resource_type: 'user',
      affected_resource_id: null, affected_resource_details: null, facility_id: null, outcome: 'Success', reason_code: null, reason_or_context: null,
      previous_state_json: null, resulting_state_json: null, session_id: null, request_id: null, client: null, source: 'direct', created_at: new Date(),
    };
    await expect(docs().insertOne({ ...base, _id: 'ok-1' } as AuditDocument)).resolves.toBeDefined();
    // Documents written before the portal fields existed stay valid; with them they must be well formed.
    await expect(docs().insertOne({ ...base, _id: 'ok-2', severity: 'critical', wah_group: 'WAH4H' } as AuditDocument)).resolves.toBeDefined();
    for (const bad of [
      { outcome: 'Maybe' },
      { actor_type: 'External_Service' }, // no service code
      { use_case_code: 'UC-XYZ-01' },
      { created_at: '2026-12-07' },
      { password: 'x' }, // additionalProperties: false
      { severity: 'urgent' },
      { wah_group: 'WAH4PCE' },
    ]) {
      await expect(docs().insertOne({ ...base, ...bad, _id: `bad-${Math.random()}` } as unknown as AuditDocument)).rejects.toThrow(/validation/i);
    }
  });

  it('UC-AGA-07 decisions go to MongoDB with the calling service code', async () => {
    const db = h.app.get<Database>(DATABASE);
    const svcId = await h.fx.service('MDBAPP');
    const cred = await issueServiceCredential(db, 'MDBAPP');
    const r = await h.get(AuthorizationService).authorizeServiceAccess({ clientId: cred.clientId, clientSecret: cred.secret }, { facilityId: svcId });
    expect(r.decision).toBe(AuthorizationDecision.Denied);
    expect(await docs().findOne({ 'resulting_state_json.decision_id': r.decisionId })).toMatchObject({
      actor_type: 'External_Service',
      external_service_actor: 'MDBAPP',
      outcome: 'Denied',
      reason_code: 'MissingOrInvalidContext',
    });
  });

  it('UC-OSO-01 / UC-OSO-02 read MongoDB: every outcome, paged by cursor', async () => {
    const c = await h.fx.central();
    const fa = await h.fx.facilityAdmin();
    const onboard = h.get(FacilityOnboardingService);
    for (let i = 0; i < 3; i++) await onboard.onboardHealthcareFacility(c, { ...facilityForm(), code: `MDB-P${i}`, name: `Paged ${i}` });
    await expectUseCaseError(onboard.onboardHealthcareFacility(fa, { ...facilityForm(), code: 'MDB-D', name: 'D' }), 'Forbidden');
    await relay.relayOnce();

    const review = h.get(OversightReviewService);
    const r = await review.reviewOperationalAndSecurityInformation(c, { audit: { useCase: 'UC-FMG-01', actorUserId: c.userId, limit: 2 } });
    expect(r.audit.coverage).toMatchObject({ source: 'MongoDB', outcomes: ['Success', 'Denied', 'Failure'] });
    expect(r.audit.records.map((x) => (x.after as { code: string }).code)).toEqual(['MDB-P2', 'MDB-P1']);
    const p2 = await review.reviewOperationalAndSecurityInformation(c, { audit: { useCase: 'UC-FMG-01', actorUserId: c.userId, limit: 2, cursor: r.audit.nextCursor } });
    expect(p2.audit.records.map((x) => (x.after as { code: string }).code)).toEqual(['MDB-P0']);
    const denied = await review.reviewOperationalAndSecurityInformation(c, { audit: { outcome: 'Denied', actorUserId: fa.userId } });
    expect(denied.audit.records).toEqual([expect.objectContaining({ use_case_code: 'UC-FMG-01', outcome: 'Denied', reason: 'WrongActor' })]);

    const report = await h.get(OperationalReportService).generateOperationalReport(c, { from: new Date(Date.now() - 3600_000).toISOString(), to: new Date(Date.now() + 60_000).toISOString() });
    expect(report.coverage.source).toBe('MongoDB');
    expect(report.totals.Denied).toBeGreaterThanOrEqual(1);
    expect(report.activity).toContainEqual(expect.objectContaining({ useCase: 'UC-FMG-01', outcome: 'Success' }));
  });

  it('portal fields: every document carries its severity and WAH group, and UC-OSO-01 filters by them', async () => {
    const c = await h.fx.central();
    const onboard = h.get(FacilityOnboardingService);
    const hosp = await onboard.onboardHealthcareFacility(c, { ...facilityForm('WAH4H'), code: 'MDB-G1', name: 'Group H' });
    const fa = await h.fx.facilityAdmin(hosp.facilityId);
    // A refusal at that facility (UC-FMG-03 is Super Admin only).
    await expectUseCaseError(h.get(ModuleAvailabilityService).configureFacilityModuleAvailability(fa, { facilityId: hosp.facilityId, moduleId: await h.fx.module(), status: 'Enabled' }), 'Forbidden');
    await relay.relayOnce();

    expect(await docs().findOne({ use_case_code: 'UC-FMG-01', affected_resource_id: hosp.facilityId, outcome: 'Success' })).toMatchObject({ severity: 'info', wah_group: 'WAH4H' });
    expect(await docs().findOne({ actor_user_id: fa.userId, outcome: 'Denied' })).toMatchObject({ severity: 'medium', wah_group: 'WAH4H' });

    const review = h.get(OversightReviewService);
    const medium = await review.reviewOperationalAndSecurityInformation(c, { audit: { severity: 'medium', wahGroup: 'WAH4H', actorUserId: fa.userId } });
    expect(medium.audit.records).toEqual([expect.objectContaining({ outcome: 'Denied', severity: 'medium', wah_group: 'WAH4H' })]);
    expect((await review.reviewOperationalAndSecurityInformation(c, { audit: { severity: 'critical', actorUserId: fa.userId } })).audit.records).toEqual([]);
    await expectUseCaseError(review.reviewOperationalAndSecurityInformation(c, { audit: { severity: 'urgent' } }), 'Invalid', 'InvalidInput');
  });

  it('no password, token or secret reaches MongoDB', async () => {
    const all = JSON.stringify(await docs().find({}).toArray());
    expect(all).not.toMatch(/argon2|password_hash|token_hash|secret_hash|code_hash/);
  });
});

mongo('MongoDB unreachable (integration)', () => {
  let h: Harness;
  beforeAll(async () => {
    const dead = await freePort();
    h = await startHarness([], { realAuditSink: true, env: { MONGO_URL: `mongodb://127.0.0.1:${dead}/?directConnection=true`, MONGO_TIMEOUT_MS: '300' } });
  });
  afterAll(() => h?.close());

  it('UC-AGA-07 denies when the audit record cannot be written (fail closed)', async () => {
    const db = h.app.get<Database>(DATABASE);
    const serviceId = await h.fx.service('DEADAPP');
    const cred = await issueServiceCredential(db, 'DEADAPP');
    const f = await h.fx.facility();
    const mod = await h.fx.module(serviceId);
    await h.fx.moduleStatus(f, mod, 'Enabled');
    const perm = await h.fx.permission(mod);
    const role = await h.fx.role();
    await h.fx.rolePermission(role, perm);
    const u = await h.fx.user();
    const uf = await h.fx.affiliate(u, f);
    await h.pg.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, role, u]);
    const { token, tokenHash } = newSessionToken();
    await h.pg.query(
      `INSERT INTO user_sessions (user_id, service_id, token_hash, idle_expires_at, absolute_expires_at) VALUES ($1, $2, $3, now() + interval '30 minutes', now() + interval '8 hours')`,
      [u, serviceId, tokenHash],
    );
    const code = (await h.pg.query(`SELECT code FROM permissions WHERE id = $1`, [perm])).rows[0].code;
    const r = await h.get(AuthorizationService).authorizeServiceAccess({ clientId: cred.clientId, clientSecret: cred.secret }, { sessionToken: token, facilityId: f, permission: code });
    expect(r.decision).toBe(AuthorizationDecision.Denied);
  });

  it('the relay leaves records in the outbox and counts the attempt', async () => {
    const c = await h.fx.central();
    const f = await h.get(FacilityOnboardingService).onboardHealthcareFacility(c, { ...facilityForm(), code: 'DEAD-1', name: 'Dead' });
    const r = await h.get(OutboxRelay).relayOnce();
    expect(r.published).toBe(0);
    expect(r.failed).toBeGreaterThanOrEqual(1);
    const row = (await h.pg.query(`SELECT published_at, publish_attempts, last_publish_error FROM outbox_events WHERE aggregate_id = $1`, [f.facilityId])).rows[0];
    expect(row).toMatchObject({ published_at: null, publish_attempts: 1 });
    expect(row.last_publish_error).toBeTruthy();
  });
});
