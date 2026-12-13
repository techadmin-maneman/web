// PostHog's capture as it leaves (src/providers/posthog/posthog.ts): one POST of a batch to its EU endpoint, the
// project's token in the body and no key in a header, each event's facts set on its person (docs/posthog/SPIKE.md).
// Nothing here is a real person or number.

import { describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import type { UsageEventToSend } from "../../../src/providers/posthog/index.ts";
import { createPostHogUsage } from "../../../src/providers/posthog/posthog.ts";
import { fakeFetch, json } from "../helpers.ts";

const log = createLogger();

const SETTINGS = { token: "phc_test_token", projectId: 384810, apiKey: null };

const BOOKED: UsageEventToSend = {
  uuid: "0190f000-0000-7000-8000-000000000001",
  event: "consultation_booked",
  distinctId: "0123456789abcdef0123456789abcdef",
  timestamp: "2026-09-20T06:30:00.000Z",
  properties: {},
  facts: {
    name: "Ravi Testname +919810012345",
    city: "Gurgaon",
    stage: "lead",
    standing: null,
    channel: "meta_ads",
    package: null,
    whatsapp_launches: false,
    whatsapp_visits: true,
    lead_month: "2026-09",
  },
};

const PAID: UsageEventToSend = {
  ...BOOKED,
  uuid: "0190f000-0000-7000-8000-000000000002",
  event: "service_paid",
  properties: { by_link: true },
  facts: null,
};

describe("PostHog's capture", () => {
  it("is one POST to its EU batch endpoint, the token in the body, each event's facts set on its person", async () => {
    const { fetch, calls } = fakeFetch({ "https://eu.i.posthog.com/": () => json({ status: "Ok" }) });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).send([BOOKED, PAID])).toEqual({ kind: "sent" });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([["POST", "https://eu.i.posthog.com/batch/"]]);
    expect(calls[0]?.headers.get("authorization")).toBeNull();
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      api_key: "phc_test_token",
      historical_migration: false,
      batch: [
        {
          event: "consultation_booked",
          distinct_id: BOOKED.distinctId,
          timestamp: BOOKED.timestamp,
          uuid: BOOKED.uuid,
          properties: { $set: BOOKED.facts },
        },
        {
          event: "service_paid",
          distinct_id: PAID.distinctId,
          timestamp: PAID.timestamp,
          uuid: PAID.uuid,
          properties: { by_link: true },
        },
      ],
    });
  });

  it.each([
    [401, { type: "authentication_error", code: "invalid_api_key" }, "held"],
    [503, {}, "failed"],
    [400, { type: "validation_error", code: "invalid_payload" }, "failed"],
  ])("answers a %i as %s", async (status, body, kind) => {
    const { fetch } = fakeFetch({ "https://eu.i.posthog.com/": () => json(body, status) });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).send([BOOKED])).toMatchObject({ kind });
  });
});

describe("PostHog forgetting a person", () => {
  const KEYED = { ...SETTINGS, apiKey: "phx_worker_key_for_tests" };

  it("is one POST to the project's bulk delete, the Worker's key as a bearer, events and recordings too", async () => {
    const { fetch, calls } = fakeFetch({
      "https://eu.posthog.com/": () => json({ persons_queued_for_deletion: 1 }, 202),
    });

    expect(await createPostHogUsage(KEYED, { fetch, log }).forget(BOOKED.distinctId)).toEqual({ kind: "sent" });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([
      ["POST", "https://eu.posthog.com/api/projects/384810/persons/bulk_delete/"],
    ]);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer phx_worker_key_for_tests");
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      distinct_ids: [BOOKED.distinctId],
      delete_events: true,
      delete_recordings: true,
    });
  });

  it("holds, and calls nothing, while the Worker has no key", async () => {
    const { fetch, calls } = fakeFetch({});

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).forget(BOOKED.distinctId)).toEqual({
      kind: "held",
      error: "no_api_key",
    });
    expect(calls).toEqual([]);
  });

  it.each([
    [401, "held"],
    [403, "held"],
    [503, "failed"],
  ])("answers a %i as %s", async (status, kind) => {
    const { fetch } = fakeFetch({ "https://eu.posthog.com/": () => json({}, status) });

    expect(await createPostHogUsage(KEYED, { fetch, log }).forget(BOOKED.distinctId)).toMatchObject({ kind });
  });
});
