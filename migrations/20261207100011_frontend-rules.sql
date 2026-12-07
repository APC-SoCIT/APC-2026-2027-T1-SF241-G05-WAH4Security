-- WAHrden schema, migration 11: the rules and fields the WAH4Security frontend (app/wahrden-ui) uses,
-- adopted by the project owner on 7 Dec 2026, plus the frontend team's request of the same day.
-- All timestamps are timestamptz, stored in UTC.

-- Up Migration

-- 1. Lockout (client answer): 3 wrong passwords -> 1 minute, each further lock twice as long.
--    lockout_count = locks so far in the current run of failures; reset by a successful sign-in.
ALTER TABLE user_credentials
  ADD COLUMN lockout_count integer NOT NULL DEFAULT 0 CHECK (lockout_count >= 0);

-- 2. Person fields from the client's user creation form. display_name stays (derived from the
--    names when they are given) so existing readers keep working. All nullable for existing rows.
ALTER TABLE users
  ADD COLUMN last_name   text CHECK (last_name IS NULL OR length(btrim(last_name)) BETWEEN 1 AND 100),
  ADD COLUMN first_name  text CHECK (first_name IS NULL OR length(btrim(first_name)) BETWEEN 1 AND 100),
  ADD COLUMN middle_name text CHECK (middle_name IS NULL OR length(btrim(middle_name)) BETWEEN 1 AND 100),
  ADD COLUMN sex         text CHECK (sex IS NULL OR sex IN ('Female', 'Male')),
  ADD COLUMN birth_date  date CHECK (birth_date IS NULL OR birth_date >= DATE '1900-01-01'),
  ADD COLUMN designation text CHECK (designation IS NULL OR length(btrim(designation)) BETWEEN 1 AND 120),
  ADD COLUMN employer    text CHECK (employer IS NULL OR length(btrim(employer)) BETWEEN 1 AND 200);

-- 3. Activation links (UCDFD v10.7 as shown by the frontend). Only a SHA-256 hash of the link token
--    is stored (rule 3). One row per link issued; a resend supersedes the open link.
CREATE TYPE activation_email_result AS ENUM ('Sent', 'Failed');
CREATE TABLE account_activation_links (
  id             uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id        uuid NOT NULL REFERENCES users (id),
  token_hash     text NOT NULL UNIQUE,
  sent_to        citext NOT NULL,                     -- the personal email the link was sent to
  email_result   activation_email_result,             -- null only while the send is in progress
  resend_count   integer NOT NULL DEFAULT 0 CHECK (resend_count >= 0),  -- 0 = first link, n = n-th resend
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES users (id),
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz,                         -- the person set their password with it
  superseded_at  timestamptz,                         -- a newer link replaced it
  CONSTRAINT ck_activation_expiry CHECK (expires_at > created_at),
  CONSTRAINT ck_activation_closed_once CHECK (used_at IS NULL OR superseded_at IS NULL)
);
CREATE UNIQUE INDEX uq_activation_open ON account_activation_links (user_id) WHERE used_at IS NULL AND superseded_at IS NULL;
CREATE TRIGGER tr_activation_links_no_delete BEFORE DELETE ON account_activation_links FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- 4. Data Privacy Statement and Terms and Conditions acceptance (client form: DPS, TAC). Append-only.
CREATE TYPE policy_document AS ENUM ('DataPrivacyStatement', 'TermsAndConditions');
CREATE TABLE policy_acceptances (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id     uuid NOT NULL REFERENCES users (id),
  document    policy_document NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users (id)              -- the administrator who recorded it at onboarding
);
CREATE INDEX ix_policy_acceptances_user ON policy_acceptances (user_id, document);
CREATE TRIGGER tr_policy_acceptances_append_only BEFORE UPDATE OR DELETE ON policy_acceptances
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- 5. Facility fields from the client's onboarding form. facility_type becomes a fixed list (the five
--    client facility types plus the client head office); earlier free-text values that are not on
--    the list are cleared (dev data only at the time of writing).
UPDATE facilities SET facility_type = NULL
 WHERE facility_type IS NOT NULL AND facility_type NOT IN (
   'Rural Health Unit', 'Private YAKAP facility', 'OPD Hospital with YAKAP',
   'Private facility with MCP', 'Private facility with ABTC', 'Client head office');
ALTER TABLE facilities
  ADD CONSTRAINT ck_facility_type CHECK (facility_type IS NULL OR facility_type IN (
    'Rural Health Unit', 'Private YAKAP facility', 'OPD Hospital with YAKAP',
    'Private facility with MCP', 'Private facility with ABTC', 'Client head office')),
  ADD COLUMN doh_code                 text UNIQUE CHECK (doh_code IS NULL OR length(btrim(doh_code)) BETWEEN 1 AND 40),
  ADD COLUMN wah_group                text CHECK (wah_group IS NULL OR wah_group IN ('WAH4C', 'WAH4H')),  -- WAH4Clinic / WAH4Hospital
  ADD COLUMN philhealth_accreditation text CHECK (philhealth_accreditation IS NULL OR length(btrim(philhealth_accreditation)) BETWEEN 1 AND 60),
  ADD COLUMN contact_email            citext CHECK (contact_email IS NULL OR length(contact_email) <= 254),
  ADD COLUMN contact_phone            text CHECK (contact_phone IS NULL OR contact_phone ~ '^\+?[0-9 ()-]{7,20}$'),
  ADD COLUMN contact_person           text CHECK (contact_person IS NULL OR length(btrim(contact_person)) BETWEEN 1 AND 200),
  -- Documents received: only whether each is on file. The Cipherkey value itself is never stored.
  ADD COLUMN cipherkey_on_file        boolean NOT NULL DEFAULT false,
  ADD COLUMN moa_on_file              boolean NOT NULL DEFAULT false,
  ADD COLUMN moa_annexes_on_file      boolean NOT NULL DEFAULT false,
  ADD COLUMN nda_on_file              boolean NOT NULL DEFAULT false;
CREATE INDEX ix_facilities_group ON facilities (wah_group);

-- 6. Session device and IP (the fields the client asked to see when reviewing sessions).
ALTER TABLE user_sessions
  ADD COLUMN client_ip  inet,
  ADD COLUMN user_agent text CHECK (user_agent IS NULL OR length(user_agent) <= 512);

-- 7. Roles carry the frontend's role scope: Super Admin (Central), Facility Admin (Facility), and
--    every other role (Service). Authority still comes only from administrative_assignments.
CREATE TYPE role_scope AS ENUM ('Central', 'Facility', 'Service');
ALTER TABLE roles ADD COLUMN role_scope role_scope NOT NULL DEFAULT 'Service';

-- 8. Several Facility Admins per facility (frontend: "A facility may have several administrators").
--    One live admin scope per person stays (uq_admin_scope_live_per_user).
DROP INDEX uq_admin_one_facility_admin_per_facility_interim;

-- 9. Requests: the requester may cancel a Pending request; a reviewer must give a reason for
--    ModifiedApproved and Rejected (frontend chk_gr_reason_required).
UPDATE access_requests SET reviewer_note = '(no reason recorded before migration 11)'
 WHERE status IN ('ModifiedApproved', 'Rejected') AND reviewer_note IS NULL;
UPDATE module_change_requests SET reviewer_note = '(no reason recorded before migration 11)'
 WHERE status IN ('ModifiedApproved', 'Rejected') AND reviewer_note IS NULL;

ALTER TABLE access_requests
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES users (id),
  DROP CONSTRAINT ck_access_request_review,
  ADD CONSTRAINT ck_access_request_review CHECK (
    (status IN ('Pending', 'Cancelled')) = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  ADD CONSTRAINT ck_access_request_cancel CHECK (
    (status = 'Cancelled') = (cancelled_at IS NOT NULL) AND (cancelled_at IS NULL) = (cancelled_by IS NULL)),
  ADD CONSTRAINT ck_access_request_reason_required CHECK (
    status NOT IN ('ModifiedApproved', 'Rejected') OR reviewer_note IS NOT NULL);

ALTER TABLE module_change_requests
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by uuid REFERENCES users (id),
  DROP CONSTRAINT ck_module_request_review,
  ADD CONSTRAINT ck_module_request_review CHECK (
    (status IN ('Pending', 'Cancelled')) = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  DROP CONSTRAINT ck_module_request_decision,
  ADD CONSTRAINT ck_module_request_decision CHECK (
    (status IN ('Pending', 'Rejected', 'Cancelled') AND approved_status IS NULL)
    OR (status = 'Approved' AND approved_status = requested_status)
    OR (status = 'ModifiedApproved' AND approved_status IS NOT NULL AND approved_status <> requested_status)),
  ADD CONSTRAINT ck_module_request_cancel CHECK (
    (status = 'Cancelled') = (cancelled_at IS NOT NULL) AND (cancelled_at IS NULL) = (cancelled_by IS NULL)),
  ADD CONSTRAINT ck_module_request_reason_required CHECK (
    status NOT IN ('ModifiedApproved', 'Rejected') OR reviewer_note IS NOT NULL),
  -- Nobody asks for a failed setup.
  ADD CONSTRAINT ck_module_request_no_config_failed CHECK (
    requested_status <> 'ConfigFailed' AND (approved_status IS NULL OR approved_status <> 'ConfigFailed'));

-- Down Migration

ALTER TABLE module_change_requests
  DROP CONSTRAINT ck_module_request_no_config_failed,
  DROP CONSTRAINT ck_module_request_reason_required,
  DROP CONSTRAINT ck_module_request_cancel,
  DROP CONSTRAINT ck_module_request_decision,
  ADD CONSTRAINT ck_module_request_decision CHECK (
    (status IN ('Pending', 'Rejected') AND approved_status IS NULL)
    OR (status = 'Approved' AND approved_status = requested_status)
    OR (status = 'ModifiedApproved' AND approved_status IS NOT NULL AND approved_status <> requested_status)),
  DROP CONSTRAINT ck_module_request_review,
  ADD CONSTRAINT ck_module_request_review CHECK (
    (status = 'Pending') = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  DROP COLUMN cancelled_by,
  DROP COLUMN cancelled_at;

ALTER TABLE access_requests
  DROP CONSTRAINT ck_access_request_reason_required,
  DROP CONSTRAINT ck_access_request_cancel,
  DROP CONSTRAINT ck_access_request_review,
  ADD CONSTRAINT ck_access_request_review CHECK (
    (status = 'Pending') = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  DROP COLUMN cancelled_by,
  DROP COLUMN cancelled_at;

-- Fails if a facility now has several live Facility Admins; revoke the extra ones first.
CREATE UNIQUE INDEX uq_admin_one_facility_admin_per_facility_interim ON administrative_assignments (facility_id)
  WHERE scope = 'Facility' AND revoked_at IS NULL;

ALTER TABLE roles DROP COLUMN role_scope;
DROP TYPE role_scope;

ALTER TABLE user_sessions DROP COLUMN user_agent, DROP COLUMN client_ip;

DROP INDEX ix_facilities_group;
ALTER TABLE facilities
  DROP COLUMN nda_on_file, DROP COLUMN moa_annexes_on_file, DROP COLUMN moa_on_file, DROP COLUMN cipherkey_on_file,
  DROP COLUMN contact_person, DROP COLUMN contact_phone, DROP COLUMN contact_email,
  DROP COLUMN philhealth_accreditation, DROP COLUMN wah_group, DROP COLUMN doh_code,
  DROP CONSTRAINT ck_facility_type;

DROP TABLE policy_acceptances;
DROP TYPE policy_document;
DROP TABLE account_activation_links;
DROP TYPE activation_email_result;

ALTER TABLE users
  DROP COLUMN employer, DROP COLUMN designation, DROP COLUMN birth_date, DROP COLUMN sex,
  DROP COLUMN middle_name, DROP COLUMN first_name, DROP COLUMN last_name;

ALTER TABLE user_credentials DROP COLUMN lockout_count;
