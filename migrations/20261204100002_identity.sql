-- Identity, credentials and sessions (Option A). Used by IAL and ASS.

-- Up Migration
CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  email                citext NOT NULL UNIQUE,
  display_name         text NOT NULL CHECK (length(btrim(display_name)) > 0),
  status               account_status NOT NULL DEFAULT 'Active',
  last_login_at        timestamptz,                 -- drives the 51-day inactivity job (decision 10)
  status_changed_at    timestamptz,
  status_changed_by    uuid REFERENCES users (id),  -- null when changed by the System job
  deactivated_at       timestamptz,
  deactivated_by       uuid REFERENCES users (id),
  sessions_valid_after timestamptz,                 -- sessions issued earlier are rejected
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid REFERENCES users (id),  -- null only for ops-script bootstrap users
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_users_deactivated CHECK ((status = 'Deactivated') = (deactivated_at IS NOT NULL))
);
CREATE INDEX ix_users_inactivity ON users (last_login_at) WHERE status = 'Active';
CREATE TRIGGER tr_users_no_delete BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION forbid_delete();

CREATE TABLE user_credentials (
  user_id             uuid PRIMARY KEY REFERENCES users (id),
  password_hash       text NOT NULL,                -- argon2id only; never the password (rule 3)
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  failed_attempts     integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until        timestamptz                   -- 5 failures -> 15 minutes (decision 11)
);

CREATE TABLE participating_services (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  code       text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,32}$'),  -- WAH4C, WAH4H, WAH4PCE
  name       text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE service_api_credentials (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  service_id  uuid NOT NULL REFERENCES participating_services (id),
  client_id   text NOT NULL UNIQUE,
  secret_hash text NOT NULL,                        -- argon2id; the secret is shown once at issue
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  revoked_at  timestamptz,
  CONSTRAINT ck_credential_expiry CHECK (expires_at IS NULL OR expires_at > created_at)
);
CREATE INDEX ix_service_credentials_service ON service_api_credentials (service_id) WHERE revoked_at IS NULL;

CREATE TABLE facilities (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  code          text NOT NULL UNIQUE,
  name          text NOT NULL CHECK (length(btrim(name)) > 0),
  facility_type text,
  status        facility_status NOT NULL DEFAULT 'Active',
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid REFERENCES users (id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid REFERENCES users (id)
);
CREATE TRIGGER tr_facilities_no_delete BEFORE DELETE ON facilities FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- One live session per user per participating app; service_id NULL is the admin portal (Q9).
CREATE TABLE user_sessions (
  id                  uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id             uuid NOT NULL REFERENCES users (id),
  service_id          uuid REFERENCES participating_services (id),
  active_facility_id  uuid REFERENCES facilities (id),
  token_hash          text NOT NULL UNIQUE,         -- never the raw token (rule 3)
  created_at          timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  idle_expires_at     timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  revoked_at          timestamptz,
  revoked_by          uuid REFERENCES users (id),
  revoke_reason       text,
  CONSTRAINT ck_session_expiry  CHECK (absolute_expires_at > created_at AND idle_expires_at <= absolute_expires_at),
  CONSTRAINT ck_session_revoked CHECK (revoked_at IS NOT NULL OR (revoked_by IS NULL AND revoke_reason IS NULL))
);
CREATE UNIQUE INDEX uq_session_live_per_app ON user_sessions (user_id, service_id) NULLS NOT DISTINCT
  WHERE revoked_at IS NULL;

-- Down Migration
DROP TABLE user_sessions;
DROP TABLE facilities;
DROP TABLE service_api_credentials;
DROP TABLE participating_services;
DROP TABLE user_credentials;
DROP TABLE users;
