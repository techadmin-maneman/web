// What the cities of India and the waitlist read of D1 (src/domain/clients/india-cities.ts), as the soak judges a release
// by (scripts/lib/usage-budget.ts): never the pincode directory whole, which holds some twenty thousand rows. Every name
// is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { OTHER_ROUTE_ROWS_READ, routeRowsRead } from "../../../scripts/lib/usage-budget.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { rowsReadBy } from "../jobs/cron-reads-fixtures.ts";
import { post } from "./staff-fixtures.ts";

const ops = appFor("local", fakeDependencies(), {}, "ops");
const ceilingOf = (route: string, people = 0) =>
  routeRowsRead({ boardVisits: 0, people, newLeads: 0 })[route] ?? OTHER_ROUTE_ROWS_READ;

beforeEach(async () => {
  await markDatabase();
  // As many states and districts as India Post lists, with ten pincodes each.
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 7899)
     INSERT INTO pincode_directory (pincode, district, state, office_names, refreshed_on)
     SELECT 100000 + i, 'DISTRICT ' || (i / 10), 'STATE ' || (i / 10 % 37), '', '2026-09-01' FROM n`,
  ).run();
});

/** What a second call reads: the first also reads the console's settings, once, and keeps them. */
async function readsOf(call: () => Promise<Response>): Promise<number> {
  expect((await call()).status).toBe(200);
  return rowsReadBy(call);
}

it("finds every city within its ceiling", async () => {
  const find = () => request(ops, "/api/cities/to-find");
  const { waitlist } = await (await find()).json<{ waitlist: unknown[] }>();
  expect(waitlist.length).toBeGreaterThan(790);
  expect(await readsOf(find)).toBeLessThanOrEqual(ceilingOf("/api/cities/to-find"));
});

it("sets a city, and lists who waits by city and by pincode, within theirs", async () => {
  const ids: string[] = [];
  for (let nth = 0; nth < 40; nth += 1) ids.push((await aPerson({ name: `Person ${String(nth)}` })).id ?? "");
  const [first = ""] = ids;
  for (const [nth, id] of ids.entries())
    if (nth % 4 === 0) await post(ops, `/api/clients/${id}/city`, { city: `District ${String(nth)}` });
    else
      await writeRow(
        "waitlist_entries",
        {
          id,
          pincode: String(100000 + nth * 10),
          person_id: id,
          contact_consent_at: NOW.toISOString(),
          created_at: NOW.toISOString(),
        },
        {},
      );
  const set = () => post(ops, `/api/clients/${first}/city`, { city: "District 7" });
  expect(await readsOf(set)).toBeLessThanOrEqual(ceilingOf("/api/clients/{id}/city"));
  expect(await readsOf(() => request(ops, "/api/waitlist"))).toBeLessThanOrEqual(
    ceilingOf("/api/waitlist", ids.length),
  );
});

it("names who waits for one city, and counts them on Served, within theirs", async () => {
  for (let nth = 0; nth < 40; nth += 1) {
    const { id = "" } = await aPerson({ name: `Person ${String(nth)}`, contactable: 1 });
    await aConsent(id, { purpose: "contact", notice_version: "v1", created_at: NOW.toISOString() });
    await aConsent(id, { purpose: "whatsapp_visits", notice_version: "v1", created_at: NOW.toISOString() });
    await post(ops, `/api/clients/${id}/city`, { city: "District 7" });
  }
  const names = await readsOf(() => request(ops, "/api/waitlist/people?city=District%207"));
  const served = await readsOf(() => request(ops, "/api/service-area"));
  expect(names).toBeLessThanOrEqual(ceilingOf("/api/waitlist/people", 40));
  expect(served).toBeLessThanOrEqual(ceilingOf("/api/service-area", 40));
});
