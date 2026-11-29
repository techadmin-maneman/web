-- Migration number: 0242
-- Roles (docs/decisions/0335-roles.md): the business's own roles, each a level in each area, and the roles each member
-- of staff holds, each at a place. The built-in roles are the release's own (src/policy/roles.ts), held here by key.
-- Whether grants or roles decide is one more column on the access mode: grants, until it is switched. New tables and a
-- column with a default, so the Worker already deployed reads and writes none of them.

CREATE TABLE roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  changed_by TEXT,
  changed_at TEXT
);

-- An area a role leaves out is none.
CREATE TABLE role_levels (
  role_id TEXT NOT NULL REFERENCES roles (id),
  area TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('view', 'act', 'manage')),
  PRIMARY KEY (role_id, area)
);

CREATE TABLE staff_roles (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL REFERENCES staff (email),
  -- A built-in role's key (src/policy/roles.ts), or a row of roles.
  role TEXT NOT NULL,
  geography TEXT NOT NULL CHECK (geography IN ('national', 'zone', 'city')),
  -- The zone's or the city's name; NULL for national, which names no place.
  place TEXT,
  given_by TEXT NOT NULL,
  given_at TEXT NOT NULL,
  CHECK ((geography = 'national') = (place IS NULL))
);

-- A role is held once at a place.
CREATE UNIQUE INDEX staff_roles_once ON staff_roles (email, role, geography, ifnull(place, ''));
CREATE INDEX staff_roles_by_role ON staff_roles (role);

ALTER TABLE staff_access_mode ADD COLUMN model TEXT NOT NULL DEFAULT 'grants' CHECK (model IN ('grants', 'roles'));
