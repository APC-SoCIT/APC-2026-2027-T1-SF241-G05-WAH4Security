-- WAHrden schema, migration 12: which modules each facility type starts with (frontend data.ts
-- TYPE_MODULES, client questionnaire section 13). UC-FMG-01 turns these on when a facility is
-- onboarded; after that, availability is changed only through UC-FMG-03 as before.
-- No use case maintains this list yet (like services and modules, C7): seed / ops scripts only.

-- Up Migration

CREATE TABLE facility_type_modules (
  facility_type text NOT NULL CHECK (facility_type IN (
    'Rural Health Unit', 'Private YAKAP facility', 'OPD Hospital with YAKAP',
    'Private facility with MCP', 'Private facility with ABTC', 'Client head office')),
  module_id     uuid NOT NULL REFERENCES modules (id),
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (facility_type, module_id)
);
CREATE INDEX ix_facility_type_modules_module ON facility_type_modules (module_id);

-- Down Migration

DROP TABLE facility_type_modules;
