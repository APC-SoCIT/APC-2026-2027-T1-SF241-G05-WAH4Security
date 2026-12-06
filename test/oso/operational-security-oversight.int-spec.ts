/** UC-OSO-01 Review Operational & Security Information, UC-OSO-02 Generate Operational Report. */
import { OversightReviewService } from '../../src/oso/oversight-review.service';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { DATABASE, type Database } from '../../src/common/database/database';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('Module 5 OSO (integration)', () => {
  let h: Harness;
  let review: OversightReviewService;
  beforeAll(async () => {
    h = await startHarness();
    review = h.get(OversightReviewService);
  });
  afterAll(() => h.close());
  afterEach(() => jest.restoreAllMocks());

  const lastDirect = () => h.direct[h.direct.length - 1]!;
  const lastOutbox = async () => (await h.outbox()).at(-1)!;

  describe('UC-OSO-01 Review Operational & Security Information', () => {
    it('returns the snapshot and the audit trail, with coverage; audits the review without its content', async () => {
      const c = await h.fx.central();
      const onboard = h.get(FacilityOnboardingService);
      const f = await onboard.onboardHealthcareFacility(c, { code: 'OSO-F1', name: 'Oversight Facility' });
      await h.fx.user({ password: false });
      const locked = await h.fx.user();
      await h.pg.query(`UPDATE user_credentials SET locked_until = now() + interval '10 minutes' WHERE user_id = $1`, [locked]);

      const r = await review.reviewOperationalAndSecurityInformation(c, { audit: { useCase: 'UC-FMG-01' } });
      expect(r.snapshot.facilities.byStatus.Active).toBeGreaterThanOrEqual(1);
      expect(r.snapshot.accounts.lockedNow).toBe(1);
      expect(r.snapshot.accounts.withoutPassword).toBeGreaterThanOrEqual(1);
      expect(r.snapshot.sessions.byApp.Portal).toBeGreaterThanOrEqual(1);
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
      for (let i = 0; i < 3; i++) await onboard.onboardHealthcareFacility(c, { code: `OSO-P${i}`, name: `Paged ${i}` });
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

    it('rejects a Facility Administrator and a plain user (C8), audited Denied', async () => {
      for (const who of [await h.fx.facilityAdmin(), await h.fx.plainUser()]) {
        await expectUseCaseError(review.reviewOperationalAndSecurityInformation(who, {}), 'Forbidden');
        expect(lastDirect()).toMatchObject({ use_case_code: 'UC-OSO-01', outcome: 'Denied' });
      }
    });

    it('rejects invalid input', async () => {
      const c = await h.fx.central();
      for (const bad of [
        { audit: { from: '2026-12-02', to: '2026-12-01' } },
        { audit: { limit: 1000 } },
        { audit: { useCase: 'UC-XXX-01' } },
        { audit: { cursor: 'abc' } },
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
});
