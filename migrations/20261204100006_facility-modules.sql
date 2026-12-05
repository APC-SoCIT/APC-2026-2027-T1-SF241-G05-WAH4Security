-- Per-facility module availability (UC-FMG-03) with trigger-maintained, append-only history.

-- Up Migration
CREATE TABLE facility_modules (
  facility_id       uuid NOT NULL REFERENCES facilities (id),
  module_id         uuid NOT NULL REFERENCES modules (id),
  status            availability_status NOT NULL,
  changed_at        timestamptz NOT NULL DEFAULT now(),
  changed_by        uuid REFERENCES users (id),
  source_request_id uuid REFERENCES module_change_requests (id),
  PRIMARY KEY (facility_id, module_id)
);
CREATE TRIGGER tr_facility_modules_no_delete BEFORE DELETE ON facility_modules FOR EACH ROW EXECUTE FUNCTION forbid_delete();

CREATE TABLE facility_module_history (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  facility_id       uuid NOT NULL REFERENCES facilities (id),
  module_id         uuid NOT NULL REFERENCES modules (id),
  old_status        availability_status,            -- null on first configuration
  new_status        availability_status NOT NULL,
  changed_at        timestamptz NOT NULL,
  changed_by        uuid REFERENCES users (id),
  source_request_id uuid REFERENCES module_change_requests (id)
);
CREATE INDEX ix_module_history_pair ON facility_module_history (facility_id, module_id, changed_at);
CREATE TRIGGER tr_module_history_append_only BEFORE UPDATE OR DELETE ON facility_module_history
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE FUNCTION record_facility_module_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO facility_module_history
    (facility_id, module_id, old_status, new_status, changed_at, changed_by, source_request_id)
  VALUES
    (NEW.facility_id, NEW.module_id,
     CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
     NEW.status, NEW.changed_at, NEW.changed_by, NEW.source_request_id);
  RETURN NEW;
END $$;

CREATE TRIGGER tr_facility_modules_history_insert AFTER INSERT ON facility_modules
  FOR EACH ROW EXECUTE FUNCTION record_facility_module_history();
CREATE TRIGGER tr_facility_modules_history_update AFTER UPDATE ON facility_modules
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION record_facility_module_history();

-- Down Migration
DROP TABLE facility_module_history;
DROP TABLE facility_modules;
DROP FUNCTION record_facility_module_history();
