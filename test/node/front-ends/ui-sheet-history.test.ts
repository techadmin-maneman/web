// An open sheet's own entry in the browser's history (packages/ui/sheetHistory.ts). Back used to leave the page
// under an open sheet, and the client's note went with it. Now Back closes the sheet and the page stays;
// the entry goes again with the sheet, so the next Back leaves the page as before. The browser's history is stood
// in for, its Back landing a moment later, as a browser's does.

import { afterEach, describe, expect, it, vi } from "vitest";

type SheetHistory = typeof import("../../../packages/ui/sheetHistory.ts");
type Router = typeof import("../../../packages/ui/router.tsx");
type Address = typeof import("../../../packages/ui/page-address.ts");

const ORIGIN = "https://app.test";

interface Entry {
  readonly state: unknown;
  readonly url: string;
}

/** One tab's window: its history's entries, the one shown, and Back, which lands a moment after it is asked. */
function standInWindow(path: string) {
  const tab = new EventTarget();
  let entries: Entry[] = [{ state: null, url: `${ORIGIN}${path}` }];
  let index = 0;
  let coming = 0;
  const shown = (): Entry => entries[index] ?? { state: null, url: ORIGIN };
  const address = (url: string | undefined) => (url === undefined ? shown().url : new URL(url, shown().url).href);
  const history = {
    get state() {
      return shown().state;
    },
    pushState(state: unknown, _unused: string, url?: string) {
      entries = [...entries.slice(0, index + 1), { state, url: address(url) }];
      index += 1;
    },
    replaceState(state: unknown, _unused: string, url?: string) {
      entries[index] = { state, url: address(url) };
    },
    back() {
      coming += 1;
      setTimeout(() => {
        coming -= 1;
        if (index === 0) return;
        index -= 1;
        tab.dispatchEvent(new Event("popstate"));
      }, 1);
    },
  };
  const location = {
    get href() {
      return shown().url;
    },
    get pathname() {
      return new URL(shown().url).pathname;
    },
  };
  return Object.assign(tab, {
    history,
    location,
    setTimeout,
    clearTimeout,
    /** Whether a Back asked for has still to land. */
    backComing: () => coming > 0,
    /** Each entry's path, and the one shown. */
    paths: () => entries.slice(0, index + 1).map((entry) => new URL(entry.url).pathname),
    /** The same with what each address asks for. */
    asked: () => entries.slice(0, index + 1).map((entry) => entry.url.slice(ORIGIN.length)),
  });
}

let tab: ReturnType<typeof standInWindow>;

/** Once every Back asked for has landed, and any that one asked for in its turn. */
async function settled(): Promise<void> {
  do await new Promise((resolve) => setTimeout(resolve, 10));
  while (tab.backComing());
}

async function load(path = "/visits/1"): Promise<SheetHistory & Router & Address> {
  vi.resetModules();
  tab = standInWindow(path);
  vi.stubGlobal("window", tab);
  vi.stubGlobal("PopStateEvent", class extends Event {});
  const router = await import("../../../packages/ui/router.tsx");
  const sheets = await import("../../../packages/ui/sheetHistory.ts");
  const address = await import("../../../packages/ui/page-address.ts");
  return { ...router, ...sheets, ...address };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("an open sheet in the history", () => {
  it("adds one entry at the page’s own address", async () => {
    const { enterSheet } = await load();
    enterSheet(() => undefined);
    expect(tab.paths()).toEqual(["/visits/1", "/visits/1"]);
  });

  it("closes on Back, and the page stays where it was", async () => {
    const { enterSheet } = await load();
    const onBack = vi.fn();
    enterSheet(onBack);
    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(tab.paths()).toEqual(["/visits/1"]);
  });

  it("stays on Back for as long as it is held, its entry put back, and closes on the next once let go", async () => {
    const { enterSheet } = await load();
    const onBack = vi.fn();
    let held = true;
    enterSheet(onBack, () => held);
    for (let back = 0; back < 2; back += 1) {
      tab.history.back();
      await settled();
      expect(onBack).not.toHaveBeenCalled();
      expect(tab.paths()).toEqual(["/visits/1", "/visits/1"]);
    }
    held = false;
    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(tab.paths()).toEqual(["/visits/1"]);
  });

  it("takes its entry out as it closes, so the next Back leaves the page as it did before", async () => {
    const { enterSheet } = await load();
    const onBack = vi.fn();
    const leave = enterSheet(onBack);
    leave();
    await settled();
    expect(tab.paths()).toEqual(["/visits/1"]);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("hands its entry to a sheet drawn in its place, as moving a visit hands it to the booking sheet", async () => {
    const { enterSheet } = await load();
    const leaveChange = enterSheet(() => undefined);
    leaveChange();
    const onBack = vi.fn();
    const leaveBooking = enterSheet(onBack);
    await settled();
    expect(tab.paths()).toEqual(["/visits/1", "/visits/1"]);

    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledTimes(1);
    leaveBooking();
    await settled();
    expect(tab.paths()).toEqual(["/visits/1"]);
  });

  it("takes out the entries of two that close together, the question and what it asked about", async () => {
    const { enterSheet } = await load();
    const [leaveAsked, leaveQuestion] = [enterSheet(() => undefined), enterSheet(() => undefined)];
    leaveQuestion();
    leaveAsked();
    await settled();
    expect(tab.paths()).toEqual(["/visits/1"]);
  });

  it("keeps the lowest of three open as the one on top closes, and as Back closes the next", async () => {
    const { enterSheet } = await load("/visits");
    const [closesLowest, closesNext] = [vi.fn(), vi.fn()];
    enterSheet(closesLowest);
    enterSheet(closesNext);
    const leaveTop = enterSheet(() => undefined);
    leaveTop();
    await settled();
    expect(closesLowest).not.toHaveBeenCalled();
    expect(closesNext).not.toHaveBeenCalled();
    tab.history.back();
    await settled();
    expect(closesNext).toHaveBeenCalledOnce();
    expect(closesLowest).not.toHaveBeenCalled();
    tab.history.back();
    await settled();
    expect(closesLowest).toHaveBeenCalledOnce();
    expect(tab.paths()).toEqual(["/visits"]);
  });

  it("closes on Back in a page read again over the entries of the sheets it had open", async () => {
    const { enterSheet } = await load("/visits");
    tab.history.pushState({ sheet: 3 }, "");
    tab.history.pushState({ sheet: 5 }, "");
    const onBack = vi.fn();
    enterSheet(onBack);
    await settled();
    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("gives a person the Back it kept, once it and its question have closed", async () => {
    const { backAfterSheets, enterSheet, go } = await load("/flows");
    go("/flows/after");
    const [leaveAsked, leaveQuestion] = [enterSheet(() => undefined), enterSheet(() => undefined)];
    backAfterSheets();
    leaveQuestion();
    leaveAsked();
    await vi.waitFor(() => {
      expect(tab.paths()).toEqual(["/flows"]);
    });
  });

  it("opened while the last sheet’s entry is on its way out, waits for it to go and then has its own", async () => {
    const { enterSheet } = await load();
    const leave = enterSheet(() => undefined);
    leave();
    await Promise.resolve();
    const onBack = vi.fn();
    enterSheet(onBack);
    await settled();
    expect(tab.paths()).toEqual(["/visits/1", "/visits/1"]);
    expect(onBack).not.toHaveBeenCalled();
  });
});

// A period chosen in a phone's sheet narrowed the list, and its address went with the sheet's entry.
describe("an address the page is given from inside a sheet", () => {
  it("is the page’s once the sheet has closed", async () => {
    const { enterSheet, keepAddress } = await load("/leads");
    const leave = enterSheet(() => undefined);
    keepAddress("/leads?joined_from=2026-12-08");
    leave();
    await settled();
    expect(tab.asked()).toEqual(["/leads?joined_from=2026-12-08"]);
    expect(tab.history.state).toBeNull();
  });

  it("is the page’s once Back has closed the sheet, held the first time", async () => {
    const { enterSheet, keepAddress } = await load("/leads");
    const onBack = vi.fn();
    let held = true;
    enterSheet(onBack, () => held);
    keepAddress("/leads?joined_from=2026-12-08");
    tab.history.back();
    await settled();
    held = false;
    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(tab.asked()).toEqual(["/leads?joined_from=2026-12-08"]);
  });

  it("goes down through a sheet beneath to the page, and Back still closes that one", async () => {
    const { enterSheet, keepAddress } = await load("/leads");
    const onBack = vi.fn();
    enterSheet(onBack);
    const leave = enterSheet(() => undefined);
    keepAddress("/leads?joined_from=2026-12-08");
    leave();
    await settled();
    expect(onBack).not.toHaveBeenCalled();
    tab.history.back();
    await settled();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(tab.asked()).toEqual(["/leads?joined_from=2026-12-08"]);
  });

  it("is never another page’s, opened from the sheet", async () => {
    const { enterSheet, go, keepAddress } = await load("/leads");
    const leave = enterSheet(() => undefined);
    keepAddress("/leads?joined_from=2026-12-08");
    go("/clients/7");
    leave();
    const leaveNext = enterSheet(() => undefined);
    leaveNext();
    await settled();
    expect(tab.asked().at(-1)).toBe("/clients/7");
  });
});

describe("a move to another page with a sheet", () => {
  it("takes the place of an open sheet’s entry, so Back from it returns to the page under the sheet", async () => {
    const { enterSheet, go } = await load("/jobs/7");
    const onBack = vi.fn();
    const leave = enterSheet(onBack);
    go("/jobs/7/done");
    leave();
    await settled();
    expect(tab.paths()).toEqual(["/jobs/7", "/jobs/7/done"]);
    expect(onBack).not.toHaveBeenCalled();
  });

  it("waits for the entry of a sheet just closed to go, so that going back over it cannot undo the move", async () => {
    const { enterSheet, go } = await load("/jobs/7");
    const leave = enterSheet(() => undefined);
    leave();
    // The entry is on its way out once this render is over; the move comes before the browser has taken it out.
    await Promise.resolve();
    go("/jobs/7/done");
    await settled();
    expect(tab.paths()).toEqual(["/jobs/7", "/jobs/7/done"]);
  });

  it("goes at once where no sheet’s entry is on its way out", async () => {
    const { go } = await load("/");
    go("/visits");
    expect(tab.paths()).toEqual(["/", "/visits"]);
  });
});
