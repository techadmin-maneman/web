-- Migration number: 0352
-- Where a job of the cron that takes a long list a part at a time has got to: the last name it reached, for its next run
-- to go on after. NULL for one that begins at the start.

ALTER TABLE cron_jobs ADD COLUMN reached TEXT;
