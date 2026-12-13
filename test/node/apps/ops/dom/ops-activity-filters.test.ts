// What Activity's address narrows the log to (apps/ops/src/activity/filters.ts): a link carries it, a value the API
// would refuse is left out, and the API is asked with only what is set.

import { afterEach, describe, expect, it, vi } from "vitest";
import { appliedOf, askedOf, filtersOf, withClient } from "../../../../../apps/ops/src/activity/filters.ts";
import { activityPath } from "../../../../../apps/ops/src/route.ts";

const CLIENT = "22000000-0000-4000-8000-000000000001";

/** The page's history entry, which keeps the name of the client picked. */
const entryHolds = (state: unknown) => vi.stubGlobal("window", { history: { state } });
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Activity’s filters", () => {
  it("are carried in the page’s address, and read back from it", () => {
    const path = activityPath({ person: CLIENT, action: "visit.cancel", from: "2026-10-01" });

    expect(path).toBe(`/activity?person=${CLIENT}&action=visit.cancel&from=2026-10-01`);
    expect(filtersOf(path.slice("/activity".length))).toMatchObject({
      person: CLIENT,
      action: "visit.cancel",
      from: "2026-10-01",
    });
  });

  it("are the whole log at /activity", () => {
    expect(activityPath({})).toBe("/activity");
  });

  it("leave out what the API would refuse: an unknown kind or action, or a date of another form", () => {
    const filters = filtersOf(
      "?actor_kind=robot&action=visit.explode&from=1%20Oct&to=2026-10-07&actor=%20care%40maneman.in%20",
    );

    expect(filters).toEqual({
      actor_kind: undefined,
      actor: "care@maneman.in",
      action: undefined,
      person: undefined,
      visit: undefined,
      from: undefined,
      to: "2026-10-07",
    });
  });

  it("ask the API with only what is set, and the page to go on from", () => {
    expect(askedOf({ person: CLIENT, actor: undefined }, "MTIw")).toEqual({ person: CLIENT, cursor: "MTIw" });
  });

  // Whether pages opened are shown has its own box in the bar, which says so: no chip repeats it.
  // The rest show on their own pills in the bar; a chip for them too said each twice.
  it("name only what a link set, the client or the visit, as their chips say it", () => {
    entryHolds(null);
    expect(appliedOf({ to: "2026-10-07", actor_kind: "technician", person: CLIENT, reads: "include" })).toEqual([
      { name: "person", words: `Client · ${CLIENT.slice(0, 8)}` },
    ]);
    expect(appliedOf({})).toEqual([]);
  });

  it("name the client picked, kept in the history entry and not in the address, and no other by that name", () => {
    entryHolds({ scroll: 120 });
    const found = { id: CLIENT, name: "Kabir Mehta", mobile: "+919810000101", stage: "active" };
    const picked = withClient(found);
    // Of all the search found of them, no more than that stays in the browser.
    expect(picked).toEqual({ scroll: 120, activityClient: { id: CLIENT, name: "Kabir Mehta" } });
    entryHolds(picked);
    expect(appliedOf({ person: CLIENT })).toEqual([{ name: "person", words: "Kabir Mehta" }]);
    const other = "33000000-0000-4000-8000-000000000001";
    expect(appliedOf({ person: other })).toEqual([{ name: "person", words: `Client · ${other.slice(0, 8)}` }]);
  });
});
