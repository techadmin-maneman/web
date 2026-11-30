-- Migration number: 0246
-- Grants no longer decide (docs/decisions/0340-grants-dropped.md): the grants table and the switch's two columns go
-- before production holds anyone (docs/decisions/0342-grants-dropped-before-launch.md). Until the new Worker serves,
-- the one before cannot take anyone off the Staff list.
-- contract: docs/decisions/0342-grants-dropped-before-launch.md

DROP TABLE staff_grants;
ALTER TABLE staff_access_mode DROP COLUMN model;
ALTER TABLE staff_access_mode DROP COLUMN roles_since;
