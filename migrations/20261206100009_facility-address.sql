-- Facility address hierarchy (UC-FMG-01 / UC-FMG-02). The SRS only says "address hierarchy";
-- this is a minimal Philippine hierarchy, all nullable. INTERIM: TODO(facility-address) confirm the
-- exact fields with the lead developers. Coordinates are optional (WGS 84 decimal degrees).

-- Up Migration
ALTER TABLE facilities
  ADD COLUMN address_line      text CHECK (length(btrim(address_line)) > 0),
  ADD COLUMN barangay          text CHECK (length(btrim(barangay)) > 0),
  ADD COLUMN city_municipality text CHECK (length(btrim(city_municipality)) > 0),
  ADD COLUMN province          text CHECK (length(btrim(province)) > 0),   -- null in NCR (no provinces)
  ADD COLUMN region            text CHECK (length(btrim(region)) > 0),     -- e.g. 'NCR'
  ADD COLUMN postal_code       text CHECK (postal_code ~ '^[0-9]{4}$'),
  ADD COLUMN latitude          numeric(9, 6) CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude         numeric(9, 6) CHECK (longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT ck_facility_coordinates CHECK ((latitude IS NULL) = (longitude IS NULL));

-- Down Migration
ALTER TABLE facilities
  DROP CONSTRAINT ck_facility_coordinates,
  DROP COLUMN longitude, DROP COLUMN latitude, DROP COLUMN postal_code, DROP COLUMN region,
  DROP COLUMN province, DROP COLUMN city_municipality, DROP COLUMN barangay, DROP COLUMN address_line;
