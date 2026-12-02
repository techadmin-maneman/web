// The console's reads, each held to the round trips it waits on D1 (docs/decisions/0350-the-consoles-speed.md): every
// trip is one more crossing to the database's region, so a read that waits on more opens its screen more slowly. The
// count is the one Server-Timing gives a signed-in caller.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";

/** Each screen's read, and the most round trips it may wait on: one for the caller and the entry, one for its own. */
const BUDGET: readonly (readonly [string, number])[] = [
  ["/api/whoami", 2],
  ["/api/tasks", 2],
  ["/api/dispatch", 2],
  ["/api/conversations?view=open", 2],
  ["/api/clients", 3],
  ["/api/technicians", 2],
  ["/api/stock", 2],
  ["/api/grievances", 2],
  ["/api/payments", 2],
  ["/api/sos", 2],
  ["/api/cities", 2],
];

const tripsOf = (timing: string | null): number => Number(/"(\d+) round trips"/.exec(timing ?? "")?.[1] ?? NaN);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

describe("the console's reads", () => {
  it.each(BUDGET)("%s waits on at most %i round trips", async (path, most) => {
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    // A second read, so the isolate's first-request checks are behind it, as they are for all but one call in many.
    await request(ops, path);
    const answer = await request(ops, path, undefined, { DB: env.DB });
    expect(answer.status).toBe(200);
    expect(tripsOf(answer.headers.get("server-timing"))).toBeLessThanOrEqual(most);
  });
});
