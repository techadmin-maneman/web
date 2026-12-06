-- Migration number: 0254
-- On the try-on job, the visitor's answer to the cookie bar at the claim, which the retargeting signal reads.
-- backfill: none. A job claimed before this release keeps null, and its claim's touch still says a decline.

-- The cookie bar's answer at the claim: what the page sent, or denied where its browser had declined already and the
-- page did not say it has since accepted; null where neither, or for a job claimed before this release.
ALTER TABLE tryon_jobs ADD COLUMN ad_consent TEXT CHECK (ad_consent IN ('granted', 'denied'));
