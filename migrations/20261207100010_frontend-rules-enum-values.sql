-- WAHrden schema, migration 10: new enum values for the frontend rules (feat/frontend-rules,
-- 7 Dec 2026: the project owner decided to follow the WAH4Security frontend, app/wahrden-ui).
-- Kept apart from migration 11 because PostgreSQL cannot use a value added by ALTER TYPE ... ADD
-- VALUE in the same transaction (migration 11's constraints refer to them).

-- Up Migration

-- New accounts stay Pending Activation until the person opens their activation link and sets a password.
ALTER TYPE account_status ADD VALUE IF NOT EXISTS 'PendingActivation' BEFORE 'Active';

-- A module whose setup at a facility failed stays off (frontend "config-failed"; Retry setup re-enables it).
ALTER TYPE availability_status ADD VALUE IF NOT EXISTS 'ConfigFailed';

-- The requester withdrew a Pending request (frontend "Cancel the request"). Requests are never deleted.
ALTER TYPE request_status ADD VALUE IF NOT EXISTS 'Cancelled';

-- Down Migration

-- PostgreSQL cannot drop an enum value. Rolling back migration 11 leaves no row using these values;
-- they stay in the types, unused. Recreate the types by hand if they really must go.
SELECT 1;
