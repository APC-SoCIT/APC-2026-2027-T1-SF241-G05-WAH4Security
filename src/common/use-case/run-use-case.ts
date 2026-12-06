import { z } from 'zod';
import type { AuditActor, AuditRecord } from '../audit/audit-record';
import type { AuditService } from '../audit/audit.service';
import { type Database, type Tx, withTransaction } from '../database/database';
import { invalid, UseCaseError } from './errors';

export interface AuditDetails {
  target: AuditRecord['target'];
  facility_id?: string | null;
  session_id?: string | null;
  request_id?: string | null;
  before?: unknown;
  after?: unknown;
}

/** What a use-case body returns: the result plus the Success audit details. */
export interface Done<T> {
  result: T;
  audit: AuditDetails;
}

/**
 * A denial whose state change must still commit (e.g. a failed-attempt counter). The runner commits,
 * audits Denied, then throws `error`.
 */
export interface DeniedAfterCommit {
  deniedAfterCommit: UseCaseError;
  audit?: Partial<AuditDetails>;
}

/** A read with no state change: refusals are still audited, a successful read writes no record. */
export interface ReadOnly<T> {
  readOnly: T;
}

export interface UseCaseMeta {
  /** e.g. 'UC-IAL-02' */
  useCase: string;
  /** e.g. 'ChangeUserAccountStatus' */
  action: string;
  /** Who is acting, as far as known before the transaction (refined via `ctx.setActor`). */
  actor: AuditActor;
  client?: { ip: string | null; userAgent: string | null };
  /** Target for Denied/Failure records when the body did not get far enough to name one. */
  target?: AuditRecord['target'];
  facilityId?: string | null;
}

export interface UseCaseContext {
  /** Refine the audit actor/facility once the caller is resolved inside the transaction. */
  setActor(actor: AuditActor, facilityId?: string | null): void;
  setTarget(target: AuditRecord['target']): void;
}

/**
 * Runs one use case the same way every time (CLAUDE.md sections 2 and 7):
 *  - the body runs in one transaction; Success is audited through the outbox inside it;
 *  - a UseCaseError rolls everything back and is audited as Denied (rule 4), then rethrown;
 *  - any other error rolls back, is audited as Failure, then rethrown.
 */
export async function runUseCase<T>(
  deps: { db: Database; audit: AuditService },
  meta: UseCaseMeta,
  body: (tx: Tx, ctx: UseCaseContext) => Promise<Done<T> | DeniedAfterCommit | ReadOnly<T>>,
): Promise<T> {
  let actor = meta.actor;
  let facilityId = meta.facilityId ?? null;
  let target = meta.target ?? null;
  const ctx: UseCaseContext = {
    setActor: (a, f) => {
      actor = a;
      if (f !== undefined) facilityId = f;
    },
    setTarget: (t) => {
      target = t;
    },
  };
  const record = (outcome: AuditRecord['outcome'], d: Partial<AuditDetails>, reason?: string): AuditRecord => ({
    occurred_at: new Date(),
    use_case_code: meta.useCase,
    action: meta.action,
    outcome,
    actor,
    target: d.target ?? target,
    facility_id: d.facility_id ?? facilityId,
    session_id: d.session_id ?? null,
    request_id: d.request_id ?? null,
    before: d.before ?? null,
    after: d.after ?? null,
    ...(reason ? { reason } : {}),
    ...(meta.client ? { client: { ip: meta.client.ip, user_agent: meta.client.userAgent } } : {}),
  });

  let outcome: Done<T> | DeniedAfterCommit | ReadOnly<T>;
  try {
    outcome = await withTransaction(deps.db, async (tx) => {
      const out = await body(tx, ctx);
      if ('result' in out) await deps.audit.recordInTransaction(tx, record('Success', out.audit));
      return out;
    });
  } catch (e) {
    if (e instanceof UseCaseError) {
      await deps.audit.recordDirect(record('Denied', {}, e.code));
    } else {
      await deps.audit.recordDirect(record('Failure', {}, 'InternalError'));
    }
    throw e;
  }
  if ('deniedAfterCommit' in outcome) {
    await deps.audit.recordDirect(record('Denied', outcome.audit ?? {}, outcome.deniedAfterCommit.code));
    throw outcome.deniedAfterCommit;
  }
  if ('readOnly' in outcome) return outcome.readOnly;
  return outcome.result;
}

/** Validates input; failures become an audited Denied with field names only (never values). */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid('InvalidInput', [...new Set(r.error.issues.map((i) => i.path.join('.') || '(root)'))]);
  return r.data;
}

export const uuid = () => z.string().uuid();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads an id from not-yet-validated input for audit targeting: only a well-formed UUID is used,
 * anything else becomes null (raw input never reaches the audit record).
 */
export function rawId(input: unknown, key: string): string | null {
  const v = typeof input === 'object' && input !== null ? (input as Record<string, unknown>)[key] : undefined;
  return typeof v === 'string' && UUID_RE.test(v) ? v : null;
}
