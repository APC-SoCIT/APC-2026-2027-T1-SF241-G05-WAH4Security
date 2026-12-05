-- Facility-scoped access (UC-AGA-02), admin scopes (C5, ops script only) and the
-- per-facility grantable allowlist (decision 14; maintained under UC-AGA-01).

-- Up Migration
CREATE TABLE user_facilities (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id           uuid NOT NULL REFERENCES users (id),
  facility_id       uuid NOT NULL REFERENCES facilities (id),
  status            affiliation_status NOT NULL DEFAULT 'Active',
  started_at        timestamptz NOT NULL DEFAULT now(),
  started_by        uuid REFERENCES users (id),
  ended_at          timestamptz,
  ended_by          uuid REFERENCES users (id),
  source_request_id uuid REFERENCES access_requests (id),
  CONSTRAINT ck_affiliation_ended CHECK ((status = 'Ended') = (ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_user_facility_active ON user_facilities (user_id, facility_id) WHERE status = 'Active';
CREATE INDEX ix_user_facilities_facility ON user_facilities (facility_id) WHERE status = 'Active';

CREATE TABLE access_assignments (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_facility_id  uuid NOT NULL REFERENCES user_facilities (id),
  role_id           uuid NOT NULL REFERENCES roles (id),
  valid_from        timestamptz NOT NULL DEFAULT now(),
  valid_until       timestamptz,                    -- null = open-ended
  granted_by        uuid NOT NULL REFERENCES users (id),
  source_request_id uuid REFERENCES access_requests (id),
  revoked_at        timestamptz,
  revoked_by        uuid REFERENCES users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_assignment_window  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CONSTRAINT ck_assignment_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX uq_assignment_live ON access_assignments (user_facility_id, role_id) WHERE revoked_at IS NULL;

-- Explicit Grant / Revoke overrides per facility assignment (decision 8). valid_until optional (G2).
CREATE TABLE assignment_permission_overrides (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_facility_id  uuid NOT NULL REFERENCES user_facilities (id),
  permission_id     uuid NOT NULL REFERENCES permissions (id),
  override_type     override_type NOT NULL,
  reason            text,
  valid_until       timestamptz,
  granted_by        uuid NOT NULL REFERENCES users (id),
  source_request_id uuid REFERENCES access_requests (id),
  revoked_at        timestamptz,
  revoked_by        uuid REFERENCES users (id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_override_window  CHECK (valid_until IS NULL OR valid_until > created_at),
  CONSTRAINT ck_override_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX uq_override_live ON assignment_permission_overrides (user_facility_id, permission_id)
  WHERE revoked_at IS NULL;

-- Central: no facility. Facility: exactly one (decision 7).
CREATE TABLE administrative_assignments (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  user_id     uuid NOT NULL REFERENCES users (id),
  scope       admin_scope NOT NULL,
  facility_id uuid REFERENCES facilities (id),
  granted_at  timestamptz NOT NULL DEFAULT now(),
  granted_by  uuid REFERENCES users (id),          -- null when granted by the ops script (C5)
  revoked_at  timestamptz,
  revoked_by  uuid REFERENCES users (id),
  CONSTRAINT ck_admin_scope_facility CHECK (
    (scope = 'Central' AND facility_id IS NULL) OR (scope = 'Facility' AND facility_id IS NOT NULL)),
  CONSTRAINT ck_admin_scope_revoked CHECK (revoked_at IS NOT NULL OR revoked_by IS NULL)
);
-- G3: one live admin scope per person.
CREATE UNIQUE INDEX uq_admin_scope_live_per_user ON administrative_assignments (user_id) WHERE revoked_at IS NULL;
-- G3 INTERIM (not yet decided by the client, 2026-12-04): at most one live Facility Administrator
-- per facility. Drop this index alone if the client allows several.
CREATE UNIQUE INDEX uq_admin_one_facility_admin_per_facility_interim ON administrative_assignments (facility_id)
  WHERE scope = 'Facility' AND revoked_at IS NULL;

CREATE TABLE facility_grantable_roles (
  facility_id uuid NOT NULL REFERENCES facilities (id),
  role_id     uuid NOT NULL REFERENCES roles (id),
  added_at    timestamptz NOT NULL DEFAULT now(),
  added_by    uuid NOT NULL REFERENCES users (id),
  PRIMARY KEY (facility_id, role_id)
);

CREATE TABLE facility_grantable_permissions (
  facility_id   uuid NOT NULL REFERENCES facilities (id),
  permission_id uuid NOT NULL REFERENCES permissions (id),
  added_at      timestamptz NOT NULL DEFAULT now(),
  added_by      uuid NOT NULL REFERENCES users (id),
  PRIMARY KEY (facility_id, permission_id)
);

-- Down Migration
DROP TABLE facility_grantable_permissions;
DROP TABLE facility_grantable_roles;
DROP TABLE administrative_assignments;
DROP TABLE assignment_permission_overrides;
DROP TABLE access_assignments;
DROP TABLE user_facilities;
