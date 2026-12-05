-- WAHrden schema, Phase 0 (M0.2). Reconciled from docs/ERD-PostgreSQL-v2.md per the decisions
-- recorded with the lead developers on 2026-12-04 (Option A: WAHrden is the identity provider).
-- All timestamps are timestamptz and stored in UTC (CLAUDE.md section 7).

-- Up Migration
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- UUIDv7 (time-ordered) primary keys. PostgreSQL 17 has no built-in uuidv7(); this follows RFC 9562.
CREATE FUNCTION uuid_generate_v7() RETURNS uuid
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  ts_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000);
  b bytea := gen_random_bytes(16);
BEGIN
  b := set_byte(b, 0, ((ts_ms >> 40) & 255)::int);
  b := set_byte(b, 1, ((ts_ms >> 32) & 255)::int);
  b := set_byte(b, 2, ((ts_ms >> 24) & 255)::int);
  b := set_byte(b, 3, ((ts_ms >> 16) & 255)::int);
  b := set_byte(b, 4, ((ts_ms >> 8) & 255)::int);
  b := set_byte(b, 5, (ts_ms & 255)::int);
  b := set_byte(b, 6, (get_byte(b, 6) & 15) | 112);  -- version 7
  b := set_byte(b, 8, (get_byte(b, 8) & 63) | 128);  -- RFC 9562 variant
  RETURN encode(b, 'hex')::uuid;
END $$;

-- Rows of lifecycle-governed tables are never hard-deleted (CLAUDE.md section 7).
CREATE FUNCTION forbid_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Rows of % are never deleted; use the lifecycle state instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

-- History tables are append-only.
CREATE FUNCTION forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;

CREATE TYPE account_status      AS ENUM ('Active', 'Inactive', 'Deactivated');
CREATE TYPE facility_status     AS ENUM ('Active', 'Inactive');
CREATE TYPE availability_status AS ENUM ('Enabled', 'Disabled', 'Removed');
CREATE TYPE affiliation_status  AS ENUM ('Active', 'Ended');
CREATE TYPE override_type       AS ENUM ('Grant', 'Revoke');
CREATE TYPE admin_scope         AS ENUM ('Central', 'Facility');
CREATE TYPE request_status      AS ENUM ('Pending', 'Approved', 'ModifiedApproved', 'Rejected');
CREATE TYPE access_request_type AS ENUM ('Onboarding', 'AccessChange');
CREATE TYPE request_item_action AS ENUM
  ('CreateUser', 'AddRole', 'RemoveRole', 'GrantPermission', 'RevokePermission', 'RemoveOverride');
CREATE TYPE request_item_origin AS ENUM ('Requested', 'Reviewer');

-- Down Migration
DROP TYPE request_item_origin;
DROP TYPE request_item_action;
DROP TYPE access_request_type;
DROP TYPE request_status;
DROP TYPE admin_scope;
DROP TYPE override_type;
DROP TYPE affiliation_status;
DROP TYPE availability_status;
DROP TYPE facility_status;
DROP TYPE account_status;
DROP FUNCTION forbid_change();
DROP FUNCTION forbid_delete();
DROP FUNCTION uuid_generate_v7();
DROP EXTENSION pgcrypto;
DROP EXTENSION citext;
