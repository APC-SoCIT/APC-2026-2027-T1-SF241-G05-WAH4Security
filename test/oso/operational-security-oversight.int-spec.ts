/** UC-OSO-01 Review Operational & Security Information, UC-OSO-02 Generate Operational Report. */
import { AuditService } from '../../src/common/audit/audit.service';
import { OperationalReportService } from '../../src/oso/operational-report.service';
import { OversightReviewService } from '../../src/oso/oversight-review.service';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { DATABASE, type Database } from '../../src/common/database/database';
import { expectUseCaseError, type Harness, startHarness, facilityForm } from '../support/use-case-harness';

describe('Module 5 OSO (integration)', () => {
  let h: Harness;
  let review: OversightReviewService;
  let report: OperationalReportService;
  beforeAll(async () => {
    h = await startHarness();
    review = h.get(OversightReviewService);
    report = h.get(OperationalReportService);
  });
  afterAll(() => h.close());
  afterEach(() => jest.restoreAllMocks());

  const lastDirect = () => h.direct[h.direct.length - 1]!;
  const lastOutbox = async () => (await h.outbox()).at(-1)!;

  describe('UC-OSO-01 Review Operational & Security Information', () => {
    it('returns the snapshot and the audit trail, with coverage; audits the review without its content', async () => {
      const c = await h.fx.central();
      const onboard = h.get(FacilityOnboardingService);
      const f = await onboard.onboardHealthcareFacility(c, { ...facilityForm(), code: 'OSO-F1', name: 'Oversight Facility' });
      await h.fx.user({ password: false });
      const locked = await h.fx.user();
      await h.pg.query(`UPDATE user_credentials SET locked_until = now() + interval '10 minutes' WHERE user_id = $1`, [locked]);

      const r = await review.reviewOperationalAndSecurityInformation(c, { audit: { useCase: 'UC-FMG-01' } });
      expect(r.snapshot!.facilities.byStatus.Active).toBeGreaterThanOrEqual(1);
      expect(r.snapshot!.accounts.lockedNow).toBe(1);
      expect(r.snapshot!.accounts.withoutPassword).toBeGreaterThanOrEqual(1);
      expect(r.snapshot!.sessions.byApp.Portal).toBeGreaterThanOrEqual(1);
      expect(r.audit.records).toEqual([expect.objectContaining({ use_case_code: 'UC-FMG-01', outcome: 'Success', target: expect.objectContaining({ id: f.facilityId }) })]);
      expect(r.audit.coverage).toMatchObject({ source: 'PostgresOutbox', outcomes: ['Success'] });
      expect(r.audit.coverage.missing.join(' ')).toMatch(/Denied and Failure/);

      const rec = await lastOutbox();
      expect(rec).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Success', actor: { type: 'User', id: c.userId }, after: { returned: 1 } });
      expect(JSON.stringify(rec)).not.toContain('Oversight Facility');
    });

    it('pages newest first with a cursor, and filters by actor and outcome', async () => {
      const c = await h.fx.central();
      const onboard = h.get(FacilityOnboardingService);
      for (let i = 0; i < 3; i++) await onboard.onboardHealthcareFacility(c, { ...facilityForm(), code: `OSO-P${i}`, name: `Paged ${i}` });
      const p1 = await review.reviewOperationalAndSecurityInformation(c, { audit: { actorUserId: c.userId, useCase: 'UC-FMG-01', limit: 2 } });
      expect(p1.audit.records.map((r) => r.after)).toEqual([expect.objectContaining({ code: 'OSO-P2' }), expect.objectContaining({ code: 'OSO-P1' })]);
      expect(p1.audit.nextCursor).not.toBeNull();
      const p2 = await review.reviewOperationalAndSecurityInformation(c, { audit: { actorUserId: c.userId, useCase: 'UC-FMG-01', limit: 2, cursor: p1.audit.nextCursor } });
      expect(p2.audit.records.map((r) => r.after)).toEqual([expect.objectContaining({ code: 'OSO-P0' })]);
      expect(p2.audit.nextCursor).toBeNull();
      // The interim source holds no Denied records: the filter returns nothing (coverage explains why).
      const denied = await review.reviewOperationalAndSecurityInformation(c, { audit: { outcome: 'Denied' } });
      expect(denied.audit.records).toEqual([]);
    });

    it('rejects a plain user, audited Denied', async () => {
      await expectUseCaseError(review.reviewOperationalAndSecurityInformation(await h.fx.plainUser(), {}), 'Forbidden');
      expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Denied' });
    });

    it('gives a Facility Admin their OWN facility audit log only, without the ecosystem snapshot (client answer)', async () => {
      const fa = await h.fx.facilityAdmin();
      const other = await h.fx.facility();
      const r = await review.reviewOperationalAndSecurityInformation(fa, {});
      expect(r.snapshot).toBeNull();
      expect(r.audit.records.every((x) => x.facility_id === fa.facilityId)).toBe(true);
      await expectUseCaseError(review.reviewOperationalAndSecurityInformation(fa, { audit: { facilityId: other } }), 'Forbidden', 'WrongFacility');
      expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Denied', reason: 'WrongFacility' });
    });

    it('rejects invalid input', async () => {
      const c = await h.fx.central();
      for (const bad of [
        { audit: { from: '2026-12-02', to: '2026-12-01' } },
        { audit: { limit: 1000 } },
        { audit: { useCase: 'UC-XXX-01' } },
        { audit: { cursor: 'not a cursor!' } },
        { extra: true },
      ]) {
        await expectUseCaseError(review.reviewOperationalAndSecurityInformation(c, bad), 'Invalid');
      }
      expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Denied' });
    });

    it('a database failure is audited as Failure', async () => {
      const c = await h.fx.central();
      const db = h.app.get<Database>(DATABASE);
      jest.spyOn(db, 'transaction').mockImplementation(() => {
        throw new Error('db down');
      });
      await expect(review.reviewOperationalAndSecurityInformation(c, {})).rejects.toThrow('db down');
      expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Failure' });
    });

    it('no secrets in the results or the audit record', async () => {
      const c = await h.fx.central();
      const r = await review.reviewOperationalAndSecurityInformation(c, { audit: { limit: 200 } });
      const text = JSON.stringify(r) + JSON.stringify(await lastOutbox());
      expect(text).not.toMatch(/argon2|token_hash|password_hash|secret_hash|code_hash/);
    });
  });

  describe('UC-OSO-02 Generate Operational Report', () => {
    const period = () => ({ from: new Date(Date.now() - 60 * 60 * 1000).toISOString(), to: new Date(Date.now() + 60 * 1000).toISOString() });

    it('counts audited actions in the period by use case and outcome; returns, does not store', async () => {
      const c = await h.fx.central();
      const onboard = h.get(FacilityOnboardingService);
      const before = await report.generateOperationalReport(c, period());
      const base = before.activity.find((r) => r.useCase === 'UC-FMG-01')?.count ?? 0;
      await onboard.onboardHealthcareFacility(c, { ...facilityForm(), code: 'OSO-R1', name: 'Report One' });
      await onboard.onboardHealthcareFacility(c, { ...facilityForm(), code: 'OSO-R2', name: 'Report Two' });
      const r = await report.generateOperationalReport(c, period());
      expect(r.activity).toContainEqual({ useCase: 'UC-FMG-01', outcome: 'Success', count: base + 2 });
      expect(r.totals.Success).toBe(r.activity.reduce((a, x) => a + x.count, 0));
      expect(r.totals).toMatchObject({ Denied: 0, Failure: 0 });
      expect(r.coverage.source).toBe('PostgresOutbox');
      expect(r.generatedBy).toBe(c.userId);
      expect(r.csv).toBeUndefined();
      expect(await lastOutbox()).toMatchObject({ use_case_code: 'UC-OSO-02', outcome: 'Success', target: { type: 'operational_report', id: r.reportId } });
    });

    it('csv format adds the activity table as CSV', async () => {
      const c = await h.fx.central();
      const r = await report.generateOperationalReport(c, { ...period(), format: 'csv' });
      const lines = r.csv!.trim().split('\n');
      expect(lines[0]).toBe('use_case,outcome,count');
      expect(lines).toHaveLength(r.activity.length + 1);
    });

    it('an empty period gives zero activity', async () => {
      const c = await h.fx.central();
      const r = await report.generateOperationalReport(c, { from: '2020-01-01T00:00:00Z', to: '2020-02-01T00:00:00Z' });
      expect(r.activity).toEqual([]);
      expect(r.totals).toEqual({ Success: 0, Denied: 0, Failure: 0 });
    });

    it('rejects a Facility Administrator and a plain user (C8), audited Denied', async () => {
      for (const who of [await h.fx.facilityAdmin(), await h.fx.plainUser()]) {
        await expectUseCaseError(report.generateOperationalReport(who, period()), 'Forbidden');
        expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-02', outcome: 'Denied' });
      }
    });

    it('rejects invalid input: missing or reversed period, longer than 366 days, unknown format', async () => {
      const c = await h.fx.central();
      for (const bad of [
        {},
        { from: '2026-12-02', to: '2026-12-01' },
        { from: '2024-01-01', to: '2026-01-01' },
        { ...period(), format: 'xlsx' },
      ]) {
        await expectUseCaseError(report.generateOperationalReport(c, bad), 'Invalid');
      }
    });

    it('an audit-store failure is a Failure, and nothing is half-reported', async () => {
      const c = await h.fx.central();
      jest.spyOn(h.get(AuditService), 'recordInTransaction').mockRejectedValue(new Error('outbox down'));
      await expect(report.generateOperationalReport(c, period())).rejects.toThrow('outbox down');
      expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-02', outcome: 'Failure' });
    });
  });
});
