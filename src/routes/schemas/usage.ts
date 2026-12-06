// The key a page measures a person under in PostHog (docs/posthog/DESIGN.md), answered where their number was proved
// or they are signed in.

import { z } from "@hono/zod-openapi";
import { USAGE_KEY_PATTERN } from "../../domain/analytics/usage-key.ts";

export const PersonKeySchema = z.union([z.string().regex(USAGE_KEY_PATTERN), z.null()]).openapi({
  description:
    "The key the page measures this person under in PostHog, the reporting copy's key for them, which names " +
    "nobody. Null where PostHog is off, for a test record, and for someone who turned measurement off.",
});
