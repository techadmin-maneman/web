-- Whether a kind of call that books a demo moves visits too (src/policy/call-kinds.ts). It is beside the shape, which a
-- release from before it reads whole, as one that books a demo. It says something only where the shape books a demo.
ALTER TABLE call_kind_versions ADD COLUMN moves_too INTEGER NOT NULL DEFAULT 0 CHECK (moves_too IN (0, 1));
-- The same of the version a test call was rung by.
ALTER TABLE call_tries ADD COLUMN moves_too INTEGER NOT NULL DEFAULT 0 CHECK (moves_too IN (0, 1));
