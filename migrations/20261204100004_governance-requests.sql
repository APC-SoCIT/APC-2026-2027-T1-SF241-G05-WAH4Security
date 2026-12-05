-- Governance requests (UC-AGA-03..06, UC-FMG-04..05). Reviews change only status (rule 2);
-- fulfilment is recorded by the fulfilling use case via fulfilled_at / fulfilled_by.
-- Reviews must use a conditional update (WHERE status = 'Pending') so a decided request is never overwritten.

-- Up Migration
CREATE TABLE access_requests (
  id            uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  facility_id   uuid NOT NULL REFERENCES facilities (id),
  request_type  access_request_type NOT NULL,
  requested_by  uuid NOT NULL REFERENCES users (id),
  status        request_status NOT NULL DEFAULT 'Pending',
  reason        text,
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_by   uuid REFERENCES users (id),
  reviewed_at   timestamptz,
  reviewer_note text,
  fulfilled_at  timestamptz,
  fulfilled_by  uuid REFERENCES users (id),
  CONSTRAINT ck_access_request_review CHECK (
    (status = 'Pending') = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CONSTRAINT ck_access_request_fulfil CHECK (
    (fulfilled_at IS NULL) = (fulfilled_by IS NULL)
    AND (fulfilled_at IS NULL OR status IN ('Approved', 'ModifiedApproved'))),
  CONSTRAINT ck_access_request_reviewer_not_requester CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by)
);
CREATE INDEX ix_access_requests_queue ON access_requests (facility_id, status, submitted_at);
CREATE TRIGGER tr_access_requests_no_delete BEFORE DELETE ON access_requests FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ModifiedApproved keeps the originally requested items (origin 'Requested', included = false
-- when the reviewer dropped them) alongside the reviewer's own items (origin 'Reviewer').
CREATE TABLE access_request_items (
  id                    uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  request_id            uuid NOT NULL REFERENCES access_requests (id),
  origin                request_item_origin NOT NULL DEFAULT 'Requested',
  included              boolean NOT NULL DEFAULT true,
  action                request_item_action NOT NULL,
  target_user_id        uuid REFERENCES users (id),  -- null for onboarding items (user not created yet)
  proposed_email        citext,
  proposed_display_name text,
  role_id               uuid REFERENCES roles (id),
  permission_id         uuid REFERENCES permissions (id),
  details               jsonb,                       -- remaining free-form context only
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_item_reviewer_included CHECK (origin = 'Requested' OR included),
  CONSTRAINT ck_item_shape CHECK (
    (action = 'CreateUser'
       AND target_user_id IS NULL AND proposed_email IS NOT NULL AND proposed_display_name IS NOT NULL
       AND role_id IS NULL AND permission_id IS NULL)
    OR (action IN ('AddRole', 'RemoveRole')
       AND proposed_email IS NULL AND role_id IS NOT NULL AND permission_id IS NULL)
    OR (action IN ('GrantPermission', 'RevokePermission', 'RemoveOverride')
       AND proposed_email IS NULL AND permission_id IS NOT NULL AND role_id IS NULL))
);
CREATE INDEX ix_items_request ON access_request_items (request_id);
CREATE INDEX ix_items_target  ON access_request_items (target_user_id);

CREATE TABLE module_change_requests (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  facility_id      uuid NOT NULL REFERENCES facilities (id),
  module_id        uuid NOT NULL REFERENCES modules (id),
  requested_status availability_status NOT NULL,
  approved_status  availability_status,             -- set on Approved (= requested) or ModifiedApproved (differs)
  requested_by     uuid NOT NULL REFERENCES users (id),
  status           request_status NOT NULL DEFAULT 'Pending',
  reason           text,
  submitted_at     timestamptz NOT NULL DEFAULT now(),
  reviewed_by      uuid REFERENCES users (id),
  reviewed_at      timestamptz,
  reviewer_note    text,
  fulfilled_at     timestamptz,
  fulfilled_by     uuid REFERENCES users (id),
  CONSTRAINT ck_module_request_review CHECK (
    (status = 'Pending') = (reviewed_by IS NULL) AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CONSTRAINT ck_module_request_decision CHECK (
    (status IN ('Pending', 'Rejected') AND approved_status IS NULL)
    OR (status = 'Approved' AND approved_status = requested_status)
    OR (status = 'ModifiedApproved' AND approved_status IS NOT NULL AND approved_status <> requested_status)),
  CONSTRAINT ck_module_request_fulfil CHECK (
    (fulfilled_at IS NULL) = (fulfilled_by IS NULL)
    AND (fulfilled_at IS NULL OR status IN ('Approved', 'ModifiedApproved'))),
  CONSTRAINT ck_module_request_reviewer_not_requester CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by)
);
CREATE INDEX ix_module_requests_queue ON module_change_requests (facility_id, status, submitted_at);
CREATE TRIGGER tr_module_change_requests_no_delete BEFORE DELETE ON module_change_requests FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- Down Migration
DROP TABLE module_change_requests;
DROP TABLE access_request_items;
DROP TABLE access_requests;
