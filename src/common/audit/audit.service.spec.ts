import type { AuditRecord } from './audit-record';
import { AuditService, type AuditSink } from './audit.service';

const record: AuditRecord = {
  occurred_at: new Date(),
  use_case_code: 'UC-ASS-03',
  action: 'AuthenticateUser',
  outcome: 'Denied',
  actor: { type: 'User', id: null },
  target: null,
  facility_id: null,
  session_id: null,
  request_id: null,
  before: null,
  after: null,
};

describe('AuditService.recordDirect', () => {
  it('writes to the sink', async () => {
    const sink: AuditSink = { write: jest.fn().mockResolvedValue(undefined) };
    await new AuditService(sink).recordDirect(record);
    expect(sink.write).toHaveBeenCalledWith({ ...record, severity: 'medium', wah_group: null });
  });

  it('never throws when the sink fails, so a denial stays a denial', async () => {
    const sink: AuditSink = { write: jest.fn().mockRejectedValue(new Error('store down')) };
    await expect(new AuditService(sink).recordDirect(record)).resolves.toBeUndefined();
  });

  it('recordDirectOrThrow surfaces sink failures (for fail-closed callers such as UC-AGA-07)', async () => {
    const sink: AuditSink = { write: jest.fn().mockRejectedValue(new Error('store down')) };
    await expect(new AuditService(sink).recordDirectOrThrow(record)).rejects.toThrow('store down');
  });
});
