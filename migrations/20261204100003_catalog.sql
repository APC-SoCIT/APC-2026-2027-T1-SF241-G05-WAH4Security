-- Global role/permission catalog (UC-AGA-01) and modules owned by participating services (Q7).

-- Up Migration
CREATE TABLE modules (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  service_id uuid NOT NULL REFERENCES participating_services (id),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_modules_service ON modules (service_id);

CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users (id)
);

CREATE TABLE permissions (
  id          uuid PRIMARY KEY DEFAULT uuid_generate_v7(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  action      text NOT NULL,
  module_id   uuid REFERENCES modules (id),         -- optional (CLAUDE.md section 3)
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users (id)
);
CREATE INDEX ix_permissions_module ON permissions (module_id);

CREATE TABLE role_permissions (
  role_id       uuid NOT NULL REFERENCES roles (id),
  permission_id uuid NOT NULL REFERENCES permissions (id),
  added_at      timestamptz NOT NULL DEFAULT now(),
  added_by      uuid REFERENCES users (id),
  PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX ix_role_permissions_permission ON role_permissions (permission_id);

-- Down Migration
DROP TABLE role_permissions;
DROP TABLE permissions;
DROP TABLE roles;
DROP TABLE modules;
