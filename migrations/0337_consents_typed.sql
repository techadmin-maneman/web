-- Whether a yes was typed on the site with a number nobody had proved, which ends no stop said on a call
-- (docs/decisions/0466-a-stop-said-on-a-call.md).

ALTER TABLE consents ADD COLUMN typed INTEGER NOT NULL DEFAULT 0;
