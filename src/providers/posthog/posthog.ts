// PostHog's capture (docs/posthog/SPIKE.md): a batch of events in one POST to its EU endpoint, the project's token in
// the body, as the site's and the app's own are sent, with no key in a header. Each event's client facts are set on
// its person. A token PostHog refuses holds every batch until someone puts it right; anything else is tried again.
// Forgetting a person is a call to its API under the Worker's own key, which holds until the key is set and taken.

import { POSTHOG_API, POSTHOG_INGEST } from "../../config/usage.ts";
import type { UsageSettings } from "../../config/usage-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "./index.ts";
import { createPostHogReads } from "./posthog-reads.ts";

const TIMEOUT_MS = 10_000;

/** PostHog's own code from a refusal's body, for the log. */
const codeOf = (body: unknown): string | null => {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

/** The request's body: each event as PostHog's batch takes it. */
function batchBody(token: string, events: readonly UsageEventToSend[]): Record<string, unknown> {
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

/** An answer as an outcome: taken; held, where its status says our token or key is refused; or to try again. */
async function outcomeOf(answer: Response | VendorUnreachable, heldOn: readonly number[]): Promise<UsageSendOutcome> {
  // An event sent twice is counted once, by its uuid, and a person forgotten twice is gone, so either goes again.
  if (answer instanceof VendorUnreachable) return { kind: "failed", error: answer.message };
  if (answer.ok) return { kind: "sent" };
  const code = codeOf(await answer.json().catch(() => null));
  const error = code === null ? String(answer.status) : `${String(answer.status)} ${code}`;
  return heldOn.includes(answer.status) ? { kind: "held", error } : { kind: "failed", error };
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
      return outcomeOf(answer, [401]);
    },
    async forget(key) {
      if (settings.apiKey === null) return { kind: "held", error: "no_api_key" };
      const answer = await vendorFetch(
        deps,
        { vendor: "posthog", step: "bulk_delete", timeoutMs: TIMEOUT_MS, codeOf },
        `${POSTHOG_API}/api/projects/${String(settings.projectId)}/persons/bulk_delete/`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` },
          body: JSON.stringify({ distinct_ids: [key], delete_events: true, delete_recordings: true }),
        },
      );
      // A key refused, or one without the scope to delete persons, waits until someone puts it right.
      return outcomeOf(answer, [401, 403]);
    },
    ...createPostHogReads(settings, deps),
  };
}
