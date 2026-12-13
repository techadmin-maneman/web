-- Migration number: 0272
-- The clients PostHog has not been told of yet (docs/decisions/0390-a-clients-name-and-number-in-posthog.md), newest
-- keyed last: the cron looks every five minutes, and reads only them.

CREATE INDEX usage_keys_untold ON usage_keys (created_at) WHERE facts_sent IS NULL;
