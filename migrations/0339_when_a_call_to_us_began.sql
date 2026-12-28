-- When a call to us began, which may be days before we found it (docs/decisions/0471-what-a-call-to-us-comes-to.md).

-- As the provider lists it; NULL for one found by a release that did not keep it, which goes by heard_at.
ALTER TABLE calls_to_us ADD COLUMN began_at TEXT;
