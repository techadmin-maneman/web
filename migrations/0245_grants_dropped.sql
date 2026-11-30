-- Migration number: 0245
-- Grants no longer decide (docs/decisions/0340-grants-dropped.md): the grants table and the switch's two columns go,
-- now that no deployed Worker reads or writes them.
-- contract: docs/decisions/0340-grants-dropped.md

DROP TABLE staff_grants;
ALTER TABLE staff_access_mode DROP COLUMN model;
ALTER TABLE staff_access_mode DROP COLUMN roles_since;
