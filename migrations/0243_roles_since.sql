-- Migration number: 0243
-- The switch to roles (docs/decisions/0337-the-switch.md): when roles took over from grants, so they may be switched
-- back for a week after. NULL while grants decide. A column with no default, so the Worker already deployed reads and
-- writes none of it.

ALTER TABLE staff_access_mode ADD COLUMN roles_since TEXT;
