// Care's task for a fit booked with the client's size, colour or density blank
// (docs/decisions/0408-hair-details-missing.md), read from the Tasks board. NOW is Monday 21 September 2026, noon in
// India; the fit is on Thursday. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { aHairProfile, anAddress, aPerson, aVisit } from "../fixtures/index.ts";

const STARTS = "2026-09-24T04:00:00.000Z";
const BOOKED = "2026-09-21T06:00:00.000Z";
const FIT = "66666666-6666-4666-8666-666666666601";
let client: string;

interface Task {
  readonly id: string;
  readonly facts: { readonly missing?: Readonly<Record<string, boolean>> };
  readonly due: string;
}
const board = async (group: string): Promise<Task[]> => {
  const ops = appFor("local", fakeDependencies(), {}, "ops");
  const body = await (await request(ops, "/api/tasks")).json<{ groups: { group: string; tasks: Task[] }[] }>();
  return body.groups.find((each) => each.group === group)?.tasks ?? [];
};
const missing = async () => (await board("fit_details_missing"))[0]?.facts.missing;
const aFit = (row: Partial<Parameters<typeof aVisit>[0]> = {}) =>
  aVisit({
    ...{ id: FIT, person_id: client, type: "first_fit", tier: "essential", window_start: STARTS },
    ...{ status: "scheduled", first_seen_at: BOOKED },
    ...row,
  });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  client = crypto.randomUUID();
  await aPerson({ id: client });
  await anAddress(client);
});

describe("a fit booked with their hair details blank", () => {
  it("is Care's at once, saying the visit and what is blank, due in four hours", async () => {
    await aFit();
    await aHairProfile(client, { base_width_in: null, density_percent: null });
    expect(await board("fit_details_missing")).toEqual([
      expect.objectContaining({
        id: FIT,
        facts: {
          ...{ group: "fit_details_missing", kind: "first_fit", starts_at: STARTS },
          missing: { size: true, colour: false, density: true },
        },
        since: BOOKED,
        due: "2026-09-21T10:00:00.000Z",
      }),
    ]);
  });

  it("is due no later than the visit", async () => {
    await aFit({ window_start: "2026-09-21T08:00:00.000Z" });
    expect((await board("fit_details_missing"))[0]?.due).toBe("2026-09-21T08:00:00.000Z");
  });

  it("is all three with no profile of ours, the client's own answers being none", async () => {
    await aFit({ type: "replacement" });
    expect(await missing()).toEqual({ size: true, colour: true, density: true });
    await aHairProfile(client, { staff: null });
    expect(await missing()).toEqual({ size: true, colour: true, density: true });
  });

  it.each([
    ["length", { base_length_in: null }, "size"],
    ["width", { base_width_in: null }, "size"],
    ["colour", { colour: null }, "colour"],
    ["density", { density_percent: null }, "density"],
  ] as const)("asks for a blank %s alone", async (_what, blank, named) => {
    await aFit();
    await aHairProfile(client, blank);
    expect(await missing()).toEqual({ size: false, colour: false, density: false, [named]: true });
  });

  it("goes once their latest profile is whole, and comes again where a later one is not", async () => {
    await aFit();
    await aHairProfile(client, { colour: null, created_at: "2026-09-01T05:00:00.000Z" });
    await aHairProfile(client, { created_at: "2026-09-02T05:00:00.000Z" });
    expect(await missing()).toBeUndefined();
    await aHairProfile(client, { colour: null, created_at: "2026-09-03T05:00:00.000Z" });
    expect(await missing()).toMatchObject({ colour: true });
  });

  it.each([
    ["a service visit", { type: "service", tier: "standard" }],
    ["a consultation and fit in one visit, measured there", { one_visit: "booked" }],
    ["one called off", { status: "cancelled" }],
    ["one under way", { status: "in_progress" }],
    ["one taken off the books", { deleted_at: BOOKED }],
    ["one whose day has passed", { window_start: "2026-09-20T04:00:00.000Z" }],
  ] as const)("is not asked of %s", async (_what, row) => {
    await aFit(row);
    expect(await board("fit_details_missing")).toEqual([]);
  });

  it("is not asked of someone erased", async () => {
    await aFit();
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(BOOKED, client).run();
    expect(await board("fit_details_missing")).toEqual([]);
  });

  it("comes before Stock at risk, which waits for the details", async () => {
    await aFit();
    await env.DB.prepare("INSERT INTO stock_risks (appointment_id, city, found_at) VALUES (?1, 'Gurgaon', ?2)")
      .bind(FIT, BOOKED)
      .run();
    expect(await board("stock_at_risk")).toEqual([]);
    await aHairProfile(client);
    expect(await board("stock_at_risk")).toHaveLength(1);
    expect(await board("fit_details_missing")).toEqual([]);
  });
});
