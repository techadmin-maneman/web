// Why a period's leads were lost, by source and city, on the console's Funnel page (src/domain/analytics/lost-leads.ts;
// docs/decisions/0413-leads-for-growth.md). Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";

/** A lead lost for `reason`, in the week asked unless said. */
async function lost(
  reason: string,
  channel: string | null,
  city: string,
  at = "2026-09-17T06:00:00.000Z",
): Promise<void> {
  const { id = "" } = await aPerson({ said_city: city });
  await writeRow(
    "person_attribution",
    { person_id: id, updated_at: at },
    { attributed_channel: channel, last_touch_channel: "whatsapp", lost_reason: reason, lost_at: at },
  );
}

const read = async (query: string) =>
  (
    await (
      await request(
        appFor("local", fakeDependencies(), {}, "ops"),
        `/api/growth/acquisition?period=week&starting=2026-09-14${query}`,
      )
    ).json<{ lost: unknown }>()
  ).lost;

beforeEach(async () => {
  await markDatabase();
  await env.DB.prepare("UPDATE cities SET active = 1").run();
  await lost("price", "meta_ads", "Gurgaon");
  await lost("price", "meta_ads", "Delhi");
  await lost("price", "google_ads", "Gurgaon");
  await lost("never_answered", null, "elsewhere");
  // Not this week's.
  await lost("price", "meta_ads", "Gurgaon", "2026-09-21T06:00:00.000Z");
});

it("counts each reason in staff's words, the commonest first, with where its leads came from and are", async () => {
  expect(await read("")).toEqual([
    {
      reason: "The price",
      leads: 3,
      sources: [
        { channel: "meta_ads", leads: 2 },
        { channel: "google_ads", leads: 1 },
      ],
      cities: [
        { city: "Gurgaon", leads: 2 },
        { city: "Delhi", leads: 1 },
      ],
    },
    {
      reason: "Never answered",
      leads: 1,
      sources: [{ channel: "direct", leads: 1 }],
      cities: [{ city: null, leads: 1 }],
    },
  ]);
});

it("keeps to the channel asked, and reads the last touch's where that is asked", async () => {
  expect(await read("&channel=google_ads")).toMatchObject([{ reason: "The price", leads: 1 }]);
  expect(await read("&by=last")).toMatchObject([
    { leads: 3, sources: [{ channel: "whatsapp", leads: 3 }] },
    { leads: 1, sources: [{ channel: "whatsapp", leads: 1 }] },
  ]);
});
