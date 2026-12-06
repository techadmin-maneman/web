-- Migration number: 0254
-- On the try-on job, the visitor's answer to the cookie bar at the claim, which the retargeting signal reads.
-- contract: docs/decisions/0362-tryon-look-shared.md
-- backfill: none. A job claimed before this release keeps null, and its claim's touch still says a decline.

-- The cookie bar's answer the claim sent; null where it sent none, or for a job claimed before this release.
ALTER TABLE tryon_jobs ADD COLUMN ad_consent TEXT CHECK (ad_consent IN ('granted', 'denied'));
