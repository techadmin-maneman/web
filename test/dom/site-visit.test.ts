// Where a visitor came from, kept in the browser and reported to the API (site/src/lib/visit.ts; ADR 0288): the first
// landing reported, and again before anything else while the API has given no reference, so a report that never
// arrived cannot make a later plain page the visitor's first touch; once a reference is kept, only a landing a campaign
// put something in is reported. Each page reports after it has loaded, and as it goes, outliving it, what the API has
// not answered. A Decline on the cookie bar goes at once, is kept until the API has heard it, and is sent again from
// the next page.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureAttribution, readAttribution, reportDeclined, visitorRef } from "../../site/src/lib/visit.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

let reported: Record<string, unknown>[];
/** Whether each landing report was sent to outlive its page. */
let keptAlive: boolean[];
let answer: () => Response | Promise<Response>;
let declines: number;
let declinesKeptAlive: boolean[];
let declineAnswer: () => Response;
/** Takes each test's page listeners away after it, so none reaches the next. */
let pages: AbortController;

/** A page's capture, its listeners taken away after the test. */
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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  pages = new AbortController();
  reported = [];
  keptAlive = [];
  declines = 0;
  declinesKeptAlive = [];
  answer = () => Response.json({ ref: "7KQ3M9XP" });
  declineAnswer = () => new Response(null, { status: 204 });
  vi.stubGlobal(
    "fetch",
    contractChecked("public", (url: string, init?: { body?: unknown; keepalive?: boolean }) => {
      if (new URL(url, location.origin).pathname === "/api/landings/declined") {
        declines += 1;
        declinesKeptAlive.push(init?.keepalive === true);
        return declineAnswer();
      }
      if (new URL(url, location.origin).pathname === "/api/landings") {
        reported.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>);
        keptAlive.push(init?.keepalive === true);
      }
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

/** The page still loading, until `loaded()`. */
const loading = () => vi.spyOn(document, "readyState", "get").mockReturnValue("loading");

async function loaded(readyState: ReturnType<typeof loading>) {
  readyState.mockReturnValue("complete");
  window.dispatchEvent(new Event("load"));
  await answered();
  await answered();
}

describe("a visitor's landings", () => {
  it("report the first, keep its reference, and leave a plain page later unreported", async () => {
    await land("/try?gclid=Cj0_test&utm_source=google&utm_medium=cpc");
    await land("/guides");

    expect(reported.map((touch) => touch.gclid ?? touch.landing_path)).toEqual(["Cj0_test"]);
    expect(visitorRef()).toBe("7KQ3M9XP");
    expect(readAttribution()).toMatchObject({ gclid: "Cj0_test" });
  });

  it("are kept at once but reported only once the page has loaded, so no report holds up its first paint", async () => {
    const readyState = loading();
    history.replaceState(null, "", "/r/PREVIEW1?utm_source=whatsapp");
    capture();
    await answered();

    expect(readAttribution()).toMatchObject({ utm_source: "whatsapp" });
    expect(reported).toEqual([]);

    await loaded(readyState);
    expect(reported.map((touch) => touch.utm_source)).toEqual(["whatsapp"]);
  });

  it("wait for the browser to be free once the page has loaded, at most three seconds", async () => {
    let free: (() => void) | undefined;
    const idle = vi.fn((run: () => void, options: { timeout: number }) => {
      free = run;
      expect(options).toEqual({ timeout: 3000 });
      return 1;
    });
    vi.stubGlobal("requestIdleCallback", idle);
    history.replaceState(null, "", "/try?utm_source=google&utm_medium=cpc");
    capture();
    await answered();

    expect(idle).toHaveBeenCalledTimes(1);
    expect(reported).toEqual([]);
    free?.();
    await answered();
    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
  });

  it("settle a second once the page has loaded, so the report starts after its first paint", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    history.replaceState(null, "", "/try?utm_source=google&utm_medium=cpc");
    captureAttribution({ stop: pages.signal });
    await vi.advanceTimersByTimeAsync(999);
    expect(reported).toEqual([]);

    await vi.advanceTimersByTimeAsync(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
  });

  it("go after three seconds where an ad tag holds the page's load up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    loading();
    history.replaceState(null, "", "/try?utm_source=google&utm_medium=cpc");
    capture();
    await vi.advanceTimersByTimeAsync(2999);
    expect(reported).toEqual([]);

    // The load waited out, then the page's settling (none here) and a free moment.
    await vi.advanceTimersByTimeAsync(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
  });

  it("go once, as the page does, where the visitor leaves before it has loaded", async () => {
    const readyState = loading();
    history.replaceState(null, "", "/book?utm_source=meta&utm_medium=paid_social");
    capture();
    window.dispatchEvent(new Event("pagehide"));
    await answered();
    await loaded(readyState);

    expect(reported.map((touch) => touch.utm_source)).toEqual(["meta"]);
    expect(keptAlive).toEqual([true]);
  });

  it("go once the page has loaded, as a plain request, and not again as it goes once answered", async () => {
    await land("/book?utm_source=meta&utm_medium=paid_social");
    window.dispatchEvent(new Event("pagehide"));
    await answered();

    expect(reported.map((touch) => touch.utm_source)).toEqual(["meta"]);
    expect(keptAlive).toEqual([false]);
  });

  it("go again, outliving the page, where it goes before the API has answered", async () => {
    const answers: (() => void)[] = [];
    answer = () =>
      new Promise<Response>((resolve) => {
        answers.push(() => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        });
      });
    await land("/book?utm_source=meta&utm_medium=paid_social");
    window.dispatchEvent(new Event("pagehide"));
    await answered();

    expect(reported.map((touch) => touch.utm_source)).toEqual(["meta", "meta"]);
    expect(keptAlive).toEqual([false, true]);
    for (const arrive of answers) arrive();
    await answered();
  });

  it("report the first landing again, not the plain page, while its report never arrived", async () => {
    // The report never arrives: the browser is offline.
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
    await land("/try?gclid=Cj0_test");
    answer = () => Response.json({ ref: "7KQ3M9XP" });
    await land("/guides");

    expect(reported.map((touch) => [touch.landing_path, touch.gclid])).toEqual([
      ["/try", "Cj0_test"],
      ["/try", "Cj0_test"],
    ]);
    // Under its own key both times, so the API keeps it once.
    expect(typeof reported[0]?.landing_key).toBe("string");
    expect(reported[1]?.landing_key).toBe(reported[0]?.landing_key);
    expect(visitorRef()).toBe("7KQ3M9XP");
  });

  it("send the first landing before this page's campaign one, stop where it fails, and send the rest as the page goes", async () => {
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
    await land("/try?gclid=Cj0_test");
    await land("/book?utm_source=meta&utm_medium=paid_social");
    expect(reported.map((touch) => touch.landing_path)).toEqual(["/try", "/try"]);

    window.dispatchEvent(new Event("pagehide"));
    await answered();
    expect(reported.map((touch) => touch.landing_path)).toEqual(["/try", "/try", "/try", "/book"]);
    expect(keptAlive).toEqual([false, false, true, true]);
  });

  it("report the first landing again while the API kept nothing for it, as when an address's hour is spent", async () => {
    answer = () => Response.json({ ref: null });
    await land("/try?gclid=Cj0_test");
    answer = () => Response.json({ ref: "7KQ3M9XP" });
    await land("/guides");

    expect(reported.map((touch) => touch.landing_path)).toEqual(["/try", "/try"]);
    expect(visitorRef()).toBe("7KQ3M9XP");
  });

  it("send a returning visitor's campaign landing no send got through again from a later page, under its own key", async () => {
    await land("/");
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
    await land("/book?utm_source=meta&utm_medium=paid_social");
    window.dispatchEvent(new Event("pagehide"));
    await answered();
    answer = () => Response.json({ ref: "7KQ3M9XP" });
    await land("/guides");
    await land("/try");

    const meta = reported.filter((touch) => touch.utm_source === "meta");
    expect(meta).toHaveLength(3);
    expect(new Set(meta.map((touch) => touch.landing_key)).size).toBe(1);
  });

  it("send an earlier unheard campaign landing before this page's newer one, and neither again once answered", async () => {
    await land("/");
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
    await land("/book?utm_source=meta&utm_medium=paid_social");
    window.dispatchEvent(new Event("pagehide"));
    await answered();
    answer = () => Response.json({ ref: "7KQ3M9XP" });
    await land("/try?utm_source=google&utm_medium=cpc");
    await land("/guides");

    expect(reported.map((touch) => touch.utm_source ?? touch.landing_path)).toEqual([
      "/",
      "meta",
      "meta",
      "meta",
      "google",
    ]);
  });

  it("go at the visitor's first tap, which comes after the page has painted", async () => {
    loading();
    history.replaceState(null, "", "/try?utm_source=google&utm_medium=cpc");
    capture();
    await answered();
    expect(reported).toEqual([]);

    window.dispatchEvent(new Event("pointerdown"));
    await answered();
    await answered();
    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
  });

  it("go at a tap in the second the page settles, without waiting it out", async () => {
    history.replaceState(null, "", "/try?utm_source=google&utm_medium=cpc");
    captureAttribution({ stop: pages.signal, settleMs: 60_000 });
    await answered();
    expect(reported).toEqual([]);

    window.dispatchEvent(new Event("pointerdown"));
    await answered();
    await answered();
    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
  });

  it("go on a browser that has no AbortSignal.timeout, as Safari before 16", async () => {
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
    Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true });
    try {
      await land("/try?utm_source=google&utm_medium=cpc");
      await reportDeclined();
    } finally {
      if (timeout !== undefined) Object.defineProperty(AbortSignal, "timeout", timeout);
    }

    expect(reported.map((touch) => touch.utm_source)).toEqual(["google"]);
    expect(declines).toBe(1);
  });

  it("report a campaign's landing later, the latest kept as the last touch", async () => {
    await land("/");
    await land("/book?utm_source=meta&utm_medium=paid_social&fbclid=IwAR_test");

    expect(reported).toHaveLength(2);
    expect(readAttribution()).toMatchObject({ utm_source: "meta", fbclid: "IwAR_test" });
  });
});

// ADR 0399: Instagram's and Facebook's browser writes the ad's own tags, with no click ID, onto every page of ours
// opened after the landing, as production saw on 11 and 12 December 2026.
describe("the pages opened after an ad's landing", () => {
  const AD = "utm_content=static%20v1&utm_term=120262124";
  const LANDING = `/areas/gurgaon?utm_source=meta&utm_medium=cpc&utm_campaign=launch-campaign&${AD}&fbclid=IwAR_one`;
  const COPIED = `utm_source=meta&utm_medium=paid&utm_campaign=gurgaon-meta-launch&${AD}`;

  it("are no new landing where the ad's browser copied its tags onto them, and the landing stays the last touch", async () => {
    await land(LANDING);
    await land(`/book?${COPIED}`);
    vi.spyOn(document, "referrer", "get").mockReturnValue(`${location.origin}/areas/gurgaon`);
    await land("/?utm_source=meta&utm_medium=paid&utm_campaign=another");

    expect(reported.map((touch) => touch.utm_campaign)).toEqual(["launch-campaign"]);
    expect(readAttribution()).toMatchObject({ utm_campaign: "launch-campaign", fbclid: "IwAR_one" });
  });

  it("are a new landing on another tap, which brings its own click ID, and on another ad", async () => {
    await land(LANDING);
    await land(LANDING.replace("IwAR_one", "IwAR_two"));
    await land(`/book?${COPIED.replace("120262124", "120262999")}`);

    expect(reported.map((touch) => touch.fbclid ?? touch.utm_term)).toEqual(["IwAR_one", "IwAR_two", "120262999"]);
  });

  it("leave the last touch alone where only Meta's click ID comes, as on a link opened from WhatsApp", async () => {
    await land("/?utm_source=google&utm_medium=cpc&gclid=Cj0_test");
    await land("/book?fbclid=IwAR_shared");

    expect(reported).toHaveLength(1);
    expect(readAttribution()).toMatchObject({ gclid: "Cj0_test" });
  });
});

describe("a page opened again with a click its visitor came by", () => {
  const GOOGLE = "/try?gclid=Cj0_one&utm_source=google&utm_medium=cpc";
  const META = "/areas/gurgaon?fbclid=IwAR_one&utm_source=meta&utm_medium=paid_social&utm_content=static";
  const OTHER = "/book?gclid=Cj0_two&utm_source=google&utm_medium=cpc";
  const clicks = () => reported.map((touch) => touch.gclid ?? touch.fbclid ?? touch.landing_path);
  const offline = () => {
    answer = () => {
      throw new TypeError("Failed to fetch");
    };
  };
  const online = () => {
    answer = () => Response.json({ ref: "7KQ3M9XP" });
  };

  it("is not reported a day later, whatever its tags and page", async () => {
    await land(GOOGLE);
    vi.setSystemTime(Date.now() + 86_400_000);
    await land(GOOGLE);
    await land("/book?gclid=Cj0_one&utm_source=other&utm_campaign=another");
    // The same address shared on Facebook, opened there.
    await land(`${GOOGLE}&fbclid=IwAR_shared`);

    expect(clicks()).toEqual(["Cj0_one"]);
    expect(readAttribution()).toMatchObject({ landing_path: "/try", utm_source: "google" });
  });

  it("leaves a later Meta ad the last touch, and is not reported by Meta's click either", async () => {
    await land(GOOGLE);
    await land(META);
    await land(GOOGLE);
    await land(META);

    expect(clicks()).toEqual(["Cj0_one", "IwAR_one"]);
    expect(readAttribution()).toMatchObject({ utm_source: "meta", fbclid: "IwAR_one" });
  });

  it("is known by an ad between the first and the last", async () => {
    await land("/");
    await land(GOOGLE);
    await land(META);
    await land(OTHER);
    await land(META);
    await land(GOOGLE);

    expect(clicks()).toEqual(["/", "Cj0_one", "IwAR_one", "Cj0_two"]);
    expect(readAttribution()).toMatchObject({ gclid: "Cj0_two" });
  });

  it("is a new landing by a new click, with a code of ours, and by an ID that is not one per click", async () => {
    await land(GOOGLE);
    await land(OTHER);
    await land(`${GOOGLE}&soc=PALM1`);
    await land("/?gbraid=0AAAA_test");
    await land("/?gbraid=0AAAA_test");

    expect(clicks()).toEqual(["Cj0_one", "Cj0_two", "Cj0_one", "/", "/"]);
  });

  it("sends the landing again, under its own key, while the API has not answered it", async () => {
    offline();
    await land(GOOGLE);
    online();
    await land(GOOGLE);
    offline();
    await land(META);
    online();
    await land(META);
    await land(META);

    expect(clicks()).toEqual(["Cj0_one", "Cj0_one", "IwAR_one", "IwAR_one"]);
    expect(reported[1]?.landing_key).toBe(reported[0]?.landing_key);
    expect(reported[3]?.landing_key).toBe(reported[2]?.landing_key);
  });

  it("sends a replaced ad's landing again until it is answered, and leaves the later ad the last touch", async () => {
    await land("/");
    offline();
    await land(GOOGLE);
    await land(META);
    online();
    await land(GOOGLE);
    const sent = reported.filter((touch) => touch.gclid === "Cj0_one");
    await land(GOOGLE);

    expect(reported.filter((touch) => touch.gclid === "Cj0_one")).toHaveLength(sent.length);
    expect(new Set(sent.map((touch) => touch.landing_key)).size).toBe(1);
    expect(readAttribution()).toMatchObject({ fbclid: "IwAR_one" });
  });

  it("leaves a second tab's ad the last touch, where the first's answer comes after it", async () => {
    await land("/");
    const answers: (() => void)[] = [];
    answer = () =>
      new Promise<Response>((resolve) => {
        answers.push(() => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        });
      });
    await land(GOOGLE);
    await land(META);
    online();
    for (const arrive of answers) arrive();
    await answered();
    await answered();
    reported = [];
    await land(GOOGLE);

    expect(clicks()).not.toContain("Cj0_one");
    expect(readAttribution()).toMatchObject({ fbclid: "IwAR_one" });
  });

  it("is forgotten 13 months after its landing, however many ads came since", async () => {
    const day = 86_400_000;
    await land(GOOGLE);
    vi.setSystemTime(Date.now() + 200 * day);
    await land(META);
    vi.setSystemTime(Date.now() + 200 * day);
    await land(OTHER);
    expect(localStorage.getItem("mm_last_touch")).not.toContain("Cj0_one");
    expect(localStorage.getItem("mm_last_touch")).toContain("IwAR_one");

    await land(GOOGLE);
    expect(clicks()).toEqual(["Cj0_one", "IwAR_one", "Cj0_two", "Cj0_one"]);
  });

  it("leaves the latest ad the last touch where the first touch is past its 13 months", async () => {
    const day = 86_400_000;
    await land("/");
    vi.setSystemTime(Date.now() + 200 * day);
    await land(GOOGLE);
    vi.setSystemTime(Date.now() + 100 * day);
    await land(META);
    vi.setSystemTime(Date.now() + 100 * day);
    await land(GOOGLE);
    expect(readAttribution()).toMatchObject({ utm_source: "meta" });
    expect(localStorage.getItem("mm_first_touch")).toContain("Cj0_one");

    await land("/guides");
    expect(readAttribution()).toMatchObject({ utm_source: "meta" });
  });

  it("is a first landing again where the browser's storage was cleared", async () => {
    await land(GOOGLE);
    localStorage.clear();
    await land(GOOGLE);

    expect(clicks()).toEqual(["Cj0_one", "Cj0_one"]);
    expect(readAttribution()).toMatchObject({ gclid: "Cj0_one" });
  });
});

describe("Meta's cookies", () => {
  const PIXEL = { fbp: "fb.1.1733100000000.123456789", fbc: "fb.1.1733100000000.IwAR_test" };
  const forget = () => {
    for (const name of ["_fbp", "_fbc"]) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  };
  afterEach(forget);

  it("go with a landing as the browser holds them when its report goes, though the Pixel set them after", async () => {
    forget();
    pages.abort();
    pages = new AbortController();
    history.replaceState(null, "", "/areas/gurgaon?utm_source=meta&utm_medium=paid_social&fbclid=IwAR_test");
    capture();
    // The Pixel sets its cookies once it has loaded, after the page was read.
    document.cookie = `_fbp=${PIXEL.fbp}; path=/`;
    document.cookie = `_fbc=${PIXEL.fbc}; path=/`;
    await answered();
    await answered();

    expect(reported).toEqual([expect.objectContaining({ landing_path: "/areas/gurgaon", ...PIXEL })]);
  });

  it("go with the lead as the browser holds them when /book is sent", async () => {
    forget();
    await land("/?utm_source=google&utm_medium=cpc&gclid=TEST");
    expect(readAttribution()).not.toHaveProperty("fbp");
    document.cookie = `_fbp=${PIXEL.fbp}; path=/`;

    expect(readAttribution()).toMatchObject({ utm_source: "google", gclid: "TEST", fbp: PIXEL.fbp });
  });

  it("leave the landing's own where the browser no longer holds them", async () => {
    forget();
    document.cookie = `_fbp=${PIXEL.fbp}; path=/`;
    await land("/?utm_source=meta&utm_medium=paid_social&fbclid=IwAR_test");
    forget();

    expect(readAttribution()).toMatchObject({ fbclid: "IwAR_test", fbp: PIXEL.fbp });
  });

  it("are left out where one is written badly, and the form goes all the same", async () => {
    forget();
    await land("/?utm_source=google&utm_medium=cpc&gclid=TEST");
    document.cookie = "_fbp=%E0%A4%A; path=/";

    expect(readAttribution()).toMatchObject({ gclid: "TEST" });
    expect(readAttribution()).not.toHaveProperty("fbp");
  });
});

describe("a Decline on the cookie bar", () => {
  it("goes at once, outliving the page", async () => {
    await reportDeclined();

    expect(declinesKeptAlive).toEqual([true]);
  });

  it("is sent again from the next page while the API never heard it, and once it has, no more", async () => {
    await land("/");
    declineAnswer = () => {
      throw new TypeError("Failed to fetch");
    };
    await reportDeclined();
    declineAnswer = () => new Response(null, { status: 204 });
    await land("/guides");
    await land("/try");

    expect(declines).toBe(2);
  });

  it("goes again once a landing report going as the visitor declined has answered", async () => {
    let arrive: (() => void) | undefined;
    answer = () =>
      new Promise<Response>((resolve) => {
        arrive = () => {
          resolve(Response.json({ ref: "7KQ3M9XP" }));
        };
      });
    await land("/?fbclid=IwAR_test");
    expect(reported).toHaveLength(1);

    const declining = reportDeclined();
    await answered();
    expect(declines).toBe(1);
    arrive?.();
    await declining;
    expect(declines).toBe(2);
    expect(localStorage.getItem("mm_decline_unsent")).toBeNull();
  });

  it("left from an earlier page goes at once, before the page has loaded and its report goes", async () => {
    localStorage.setItem("mm_decline_unsent", "1");
    const readyState = loading();
    history.replaceState(null, "", "/?utm_source=google&utm_medium=cpc");
    capture();
    await answered();

    expect(declines).toBe(1);
    expect(reported).toEqual([]);
    await loaded(readyState);
    expect(reported).toHaveLength(1);
    expect(declines).toBe(1);
  });
});
