// PostHog's capture (docs/posthog/SPIKE.md): a batch of events in one POST to its EU endpoint, the project's token in
// the body, as the site's and the app's own are sent, with no key in a header. Each event's client facts are set on
// its person. A token PostHog refuses holds every batch until someone puts it right; anything else is tried again.

import { POSTHOG_INGEST } from "../../config/usage.ts";
import type { UsageSettings } from "../../config/usage-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { UsageEventToSend, UsagePlatform } from "./index.ts";

const TIMEOUT_MS = 10_000;

/** PostHog's own code from a refusal's body, for the log. */
const codeOf = (body: unknown): string | null => {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

/** The request's body: each event as PostHog's batch takes it. */
export function batchBody(token: string, events: readonly UsageEventToSend[]): Record<string, unknown> {
  return {
    api_key: token,
    historical_migration: false,
    batch: events.map((event) => ({
      event: event.event,
      distinct_id: event.distinctId,
      timestamp: event.timestamp,
      uuid: event.uuid,
      properties: event.facts === null ? event.properties : { ...event.properties, $set: event.facts },
    })),
  };
}

export function createPostHogUsage(
  settings: UsageSettings & { readonly token: string },
  deps: VendorFetchDependencies,
): UsagePlatform {
  return {
    async send(events) {
      const answer = await vendorFetch(
        deps,
        { vendor: "posthog", step: "batch", timeoutMs: TIMEOUT_MS, codeOf },
        `${POSTHOG_INGEST}/batch/`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batchBody(settings.token, events)),
        },
      );
      // An event sent twice is counted once, by its uuid, so one that got no answer goes again.
      if (answer instanceof VendorUnreachable) return { kind: "failed", error: answer.message };
      if (answer.ok) return { kind: "sent" };
      const code = codeOf(await answer.json().catch(() => null));
      const error = code === null ? String(answer.status) : `${String(answer.status)} ${code}`;
      return answer.status === 401 ? { kind: "held", error } : { kind: "failed", error };
    },
  };
}
