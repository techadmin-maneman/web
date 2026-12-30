// Whether a landing's page was ever on screen, as the site tells the API (site/src/lib/visit.ts; ADR 0288, point 1): true
// from a page on screen; false from one never yet, then true under the same key once it is shown, by its own page or, where
// that one is gone or was never answered, by a later one. Every address and click here is made up.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureAttribution, readAttribution } from "../../site/src/lib/visit.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

let reported: Record<string, unknown>[];
/** Whether each landing report was sent to outlive its page. */
let keptAlive: boolean[];
let answer: () => Response | Promise<Response>;
/** Whether the page is on screen, as the browser says it. */
let visibility: DocumentVisibilityState;
/** Takes each page's listeners away after it, so none reaches the next. */
let pages: AbortController;

const capture = () => {
  captureAttribution({ stop: pages.signal, settleMs: 0 });
};

async function land(path: string) {
  // The page before is gone, its listeners with it.
  pages.abort();
  pages = new AbortController();
  history.replaceState(null, "", path);
  // Each landing a minute after the one before: a landing's key is its moment.
  vi.setSystemTime(Date.now() + 60_000);
  capture();
  await answered();
  await answered();
}

const GOOGLE = "/try?gclid=Cj0_one&utm_source=google&utm_medium=cpc";
const META = "/areas/gurgaon?fbclid=IwAR_one&utm_source=meta&utm_medium=paid_social&utm_content=static";
const told = () => reported.map((touch) => [touch.gclid ?? touch.fbclid ?? touch.landing_path, touch.on_screen]);
const keys = () => new Set(reported.map((touch) => touch.landing_key)).size;
const turn = async (to: DocumentVisibilityState) => {
  visibility = to;
  document.dispatchEvent(new Event("visibilitychange"));
  await answered();
  await answered();
};
const offline = () => {
  answer = () => {
    throw new TypeError("Failed to fetch");
  };
};
const online = () => {
  answer = () => Response.json({ ref: "7KQ3M9XP" });
};

/** The page still loading, until `loaded()`. */
const loading = () => vi.spyOn(document, "readyState", "get").mockReturnValue("loading");

async function loaded(readyState: ReturnType<typeof loading>) {
  readyState.mockReturnValue("complete");
  window.dispatchEvent(new Event("load"));
  await answered();
  await answered();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  pages = new AbortController();
  reported = [];
  keptAlive = [];
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  online();
  vi.stubGlobal(
    "fetch",
    contractChecked("public", (_url: string, init?: { body?: unknown; keepalive?: boolean }) => {
      reported.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>);
      keptAlive.push(init?.keepalive === true);
      return answer();
    }),
  );
});

afterEach(() => {
  pages.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("whether a landing's page was ever on screen", () => {
  it("is told as true by a visible page, once, whatever becomes of it after", async () => {
    await land(GOOGLE);
    await turn("hidden");
    await turn("visible");

    expect(told()).toEqual([["Cj0_one", true]]);
  });

  it("is told as false by a hidden page, then as true under the same key once shown, and no more", async () => {
    visibility = "hidden";
    await land(GOOGLE);
    expect(told()).toEqual([["Cj0_one", false]]);

    await turn("visible");
    await turn("hidden");
    await turn("visible");
    await land("/guides");
    expect(told()).toEqual([
      ["Cj0_one", false],
      ["Cj0_one", true],
    ]);
    expect(keys()).toBe(1);
  });

  it("is told of a plain first landing too, and never of a plain page after it", async () => {
    visibility = "hidden";
    await land("/");
    await turn("visible");
    visibility = "hidden";
    await land("/guides");
    await turn("visible");

    expect(told()).toEqual([
      ["/", false],
      ["/", true],
    ]);
  });

  it("is told once, as true, where the page was shown and hidden again before its report", async () => {
    visibility = "hidden";
    const readyState = loading();
    history.replaceState(null, "", GOOGLE);
    capture();
    await turn("visible");
    await turn("hidden");
    await loaded(readyState);

    expect(told()).toEqual([["Cj0_one", true]]);
  });

  it("is told as true after the false still going as the page is shown", async () => {
    visibility = "hidden";
    let arrive: (() => void) | undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        arrive = () => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        };
      });
    await land(GOOGLE);
    await turn("visible");
    expect(told()).toEqual([["Cj0_one", false]]);

    online();
    arrive?.();
    await answered();
    await answered();
    expect(told()).toEqual([
      ["Cj0_one", false],
      ["Cj0_one", true],
    ]);
    expect(localStorage.getItem("mm_last_unheard")).toBeNull();
  });

  it("waits for the page shown late to settle, or for the visitor's first tap", async () => {
    visibility = "hidden";
    await land(GOOGLE);
    pages.abort();
    pages = new AbortController();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    history.replaceState(null, "", META);
    captureAttribution({ stop: pages.signal });
    await vi.advanceTimersByTimeAsync(1010);
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(990);
    expect(told()).toHaveLength(2);

    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(1);
    expect(told().at(-1)).toEqual(["IwAR_one", true]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(told()).toHaveLength(3);
  });

  it("goes with the page, outliving it, where it is left as soon as it is shown", async () => {
    visibility = "hidden";
    pages.abort();
    pages = new AbortController();
    history.replaceState(null, "", GOOGLE);
    capture();
    await answered();
    await answered();
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));

    expect(told().at(-1)).toEqual(["Cj0_one", true]);
    expect(keptAlive.at(-1)).toBe(true);
  });

  it("is told as false, once, by a page closed while hidden", async () => {
    visibility = "hidden";
    loading();
    history.replaceState(null, "", GOOGLE);
    capture();
    window.dispatchEvent(new Event("pagehide"));
    await answered();

    expect(told()).toEqual([["Cj0_one", false]]);
    expect(keptAlive).toEqual([true]);
  });

  it.each([
    ["the first", "/"],
    ["a later ad's", GOOGLE],
  ])("goes again from the next page where %s was shown and the API never answered it", async (_, path) => {
    if (path !== "/") await land("/");
    reported = [];
    visibility = "hidden";
    await land(path);
    offline();
    await turn("visible");
    online();
    await land("/guides");
    await land("/book");

    expect(told().map(([, seen]) => seen)).toEqual([false, true, true]);
    expect(keys()).toBe(1);
  });

  it("is told by the ad's page loaded again, as a phone does an hour after it let the hidden tab go", async () => {
    await land("/");
    visibility = "hidden";
    await land(GOOGLE);
    await land(META);
    visibility = "visible";
    reported = [];
    vi.setSystemTime(Date.now() + 3_600_000);
    await land(META);
    await land(GOOGLE);
    await land(META);
    await land(GOOGLE);

    expect(told()).toEqual([
      ["IwAR_one", true],
      ["Cj0_one", true],
    ]);
    expect(readAttribution()).toMatchObject({ utm_source: "meta" });
  });

  it("goes again at the next opening of a replaced ad's page where the API never answered it", async () => {
    await land("/");
    visibility = "hidden";
    await land(GOOGLE);
    visibility = "visible";
    await land(META);
    offline();
    await land(GOOGLE);
    online();
    reported = [];
    await land("/guides");
    await land(GOOGLE);
    await land(GOOGLE);

    expect(told()).toEqual([["Cj0_one", true]]);
  });

  it("goes again from the next page where only the false, still going as the page was shown, was answered", async () => {
    visibility = "hidden";
    let arrive: (() => void) | undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        arrive = () => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        };
      });
    await land(GOOGLE);
    await turn("visible");
    offline();
    arrive?.();
    await answered();
    await answered();
    online();
    await land("/guides");

    expect(told().map(([, seen]) => seen)).toEqual([false, true, true]);
  });

  it("waits, on the ad's page loaded again out of sight, until that one is shown", async () => {
    visibility = "hidden";
    await land(GOOGLE);
    await land(GOOGLE);
    expect(told()).toEqual([["Cj0_one", false]]);

    await turn("visible");
    expect(told()).toEqual([
      ["Cj0_one", false],
      ["Cj0_one", true],
    ]);
    expect(keys()).toBe(1);
  });

  it("leaves another tab's unanswered ad to go again, whether or not its own report is answered", async () => {
    visibility = "hidden";
    await land("/");
    const first = pages;
    pages = new AbortController();
    visibility = "visible";
    offline();
    await land(GOOGLE);
    await turn("visible");
    first.abort();
    online();
    reported = [];
    await land("/guides");

    expect(told()).toEqual([["Cj0_one", true]]);
  });

  it.each([
    ["the last ad's", false],
    ["a replaced ad's", true],
  ])("goes again where another view showed the page while its false was going, and lost: %s", async (_, replaced) => {
    await land("/");
    visibility = "hidden";
    let arrive: (() => void) | undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        arrive = () => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        };
      });
    await land(GOOGLE);
    const hidden = pages;
    pages = new AbortController();
    visibility = "visible";
    if (replaced) {
      online();
      await land(META);
    }
    offline();
    await land(GOOGLE);
    pages.abort();
    arrive?.();
    await answered();
    await answered();
    hidden.abort();
    online();
    reported = [];
    await land(replaced ? GOOGLE : "/guides");

    expect(told()).toEqual([["Cj0_one", true]]);
  });

  it("is told of a visitor who declined, with their answer", async () => {
    visibility = "hidden";
    await land(GOOGLE);
    localStorage.setItem("mm-ad-consent", "denied");
    await turn("visible");

    expect(reported.at(-1)).toMatchObject({ on_screen: true, ad_consent: "denied" });
  });

  it("is told by the page itself where the browser refuses storage", async () => {
    const refuse = () => {
      throw new DOMException("refused", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse, clear: () => undefined });
    visibility = "hidden";
    await land(GOOGLE);
    await turn("visible");

    expect(told()).toEqual([
      ["Cj0_one", false],
      ["Cj0_one", true],
    ]);
  });

  it("is not told of a landing kept before the page could say", async () => {
    const kept = { touch: { landing_path: "/try", gclid: "Cj0_old" }, at: new Date().toISOString() };
    for (const key of ["mm_first_touch", "mm_last_touch"]) localStorage.setItem(key, JSON.stringify(kept));
    await land("/guides");

    expect(reported).toHaveLength(1);
    expect(reported[0]).not.toHaveProperty("on_screen");
  });
});
