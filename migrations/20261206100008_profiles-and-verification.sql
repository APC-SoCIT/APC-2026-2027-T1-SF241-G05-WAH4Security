-- WAHrden schema, migration 8: what UC-IAL-03 (Update Own Profile) and UC-ASS-02 (Recover Account
-- Access) need. Approved by the user on 2026-12-06. Timestamps are timestamptz, stored in UTC.

-- Up Migration

-- Optional mobile number: the destination for the Mobile OTP channel (SRS 1.1 "Email or Mobile").
ALTER TABLE users ADD COLUMN mobile_number text
  CONSTRAINT ck_users_mobile_number CHECK (mobile_number IS NULL OR mobile_number ~ '^\+?[0-9]{7,15}$');

-- 1:1 professional profile (SRS 1.1 user_professional_profiles).
-- INTERIM field set (user decision 2026-12-06): profession, license number, specialty, contact number.
-- TODO(profile-fields): confirm the final field list and which of them users may edit themselves.
CREATE TABLE user_professional_profiles (
  user_id                uuid PRIMARY KEY REFERENCES users (id),
  profession             text CHECK (profession IS NULL OR length(btrim(profession)) BETWEEN 1 AND 120),
  license_number         text UNIQUE CHECK (license_number IS NULL OR length(btrim(license_number)) BETWEEN 1 AND 64),
  specialty              text CHECK (specialty IS NULL OR length(btrim(specialty)) BETWEEN 1 AND 120),
  contact_number         text CHECK (contact_number IS NULL OR contact_number ~ '^\+?[0-9]{7,15}$'),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  updated_via_service_id uuid REFERENCES participating_services (id)  -- the app that made the last self-service change
);
CREATE TRIGGER tr_profiles_no_delete BEFORE DELETE ON user_professional_profiles FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- One-time passcodes for account recovery (UC-ASS-02) and, later, additional authentication at
-- sign-in. Only a hash of the code is stored (rule 3).
CREATE TYPE verification_purpose AS ENUM ('AccountRecovery', 'AdditionalAuth');
CREATE TYPE verification_channel AS ENUM ('Email', 'Mobile');
CREATE TYPE verification_close_reason AS ENUM ('Consumed', 'Superseded', 'Exhausted');

CREATE TABLE verification_challenges (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id      uuid NOT NULL REFERENCES users (id),
  purpose      verification_purpose NOT NULL,
  channel      verification_channel NOT NULL,
  destination  text NOT NULL,                        -- the email or mobile number the code was sent to
  code_hash    text NOT NULL,                        -- argon2id of the 6-digit code; never the code
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  attempts     integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL CHECK (max_attempts > 0),
  closed_at    timestamptz,
  close_reason verification_close_reason,
  CONSTRAINT ck_challenge_expiry CHECK (expires_at > created_at),
  CONSTRAINT ck_challenge_attempts CHECK (attempts <= max_attempts),
  CONSTRAINT ck_challenge_closed CHECK ((closed_at IS NULL) = (close_reason IS NULL))
);
-- At most one open challenge per user and purpose; issuing a new one supersedes the old.
CREATE UNIQUE INDEX uq_challenge_open ON verification_challenges (user_id, purpose) WHERE closed_at IS NULL;
CREATE INDEX ix_challenges_user_recent ON verification_challenges (user_id, purpose, created_at);

-- Down Migration
DROP TABLE verification_challenges;
DROP TYPE verification_close_reason;
DROP TYPE verification_channel;
DROP TYPE verification_purpose;
DROP TABLE user_professional_profiles;
ALTER TABLE users DROP COLUMN mobile_number;
