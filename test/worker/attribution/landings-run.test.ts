// The site's rule on which page is a new landing against the API's (ADR 0399), over seeded runs of landings in random
// order: the site's real capture on a stand-in page and storage, its reports answered by the real route. With every
// report answered the two say the same of each landing, the API told of every one by a second visitor; with reports and
// answers lost, pages left early, spent hours and leads between, no click is kept twice, the browser's last touch never
// goes back to an older ad, and no landing is lost once each ad is opened again. With pages opened out of sight, and some
// shown later, a landing is kept as seen exactly where a page of its ad was on screen.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeQueue, markDatabase, request } from "../helpers.ts";
import { site } from "../site/consultations-fixtures.ts";

const VISITOR = "0f8c2b1e-1111-4111-8111-111111111111";
const TOLD_ALL = "0f8c2b1e-2222-4222-8222-222222222222";
const HOME = "https://maneman.test";

type Report = Readonly<Record<string, string>>;
interface SiteVisit {
  captureAttribution: (capture: { stop: AbortSignal; settleMs: number }) => void;
  readAttribution: () => Report | undefined;
}
interface SiteAttribution {
  attributionFrom: (url: URL, referrer: string, cookies: string) => Report;
}

// Named apart from the import, so the site's modules, written against the DOM, are not checked with the Worker's types.
const SITE = "../../../site/src/lib";
// The site's build writes in the environment it is for.
vi.stubGlobal("__MM_ENV__", "local");
const { captureAttribution, readAttribution } = (await import(`${SITE}/visit.ts`)) as SiteVisit;
const { attributionFrom } = (await import(`${SITE}/attribution.ts`)) as SiteAttribution;

/** The same run of numbers for the same seed (mulberry32). */
function seeded(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
}

const GOOGLE = ["g1", "g2", "g3"].map((id) => `/try?gclid=Cj0_${id}&utm_source=google&utm_medium=cpc`);
const META = ["m1", "m2", "m3"].map((id) => `/book?fbclid=IwAR_${id}&utm_source=meta&utm_medium=cpc&utm_term=${id}`);
const ADS = [...GOOGLE, ...META];
const PAGES = [
  ...ADS,
  ...ADS,
  "/",
  "/guides",
  "/book?gclid=Cj0_g1&utm_source=other",
  "/try?gclid=Cj0_g2&utm_source=google&fbclid=IwAR_m1",
  "/try?gclid=Cj0_g1&soc=PALM1",
  "/?gbraid=0AAAA_test",
  "/book?utm_source=society&utm_medium=offline",
  "/book?fbclid=IwAR_shared",
];

const clickOf = (touch: Report | undefined) => touch?.gclid ?? touch?.fbclid;

let clock: number;
let page: { target: EventTarget; stop: AbortController; visibility: "visible" | "hidden" };
/** What becomes of a report: heard and answered, at once or late, never sent, its answer lost, or the hour's reports spent. */
let fate: () => "answered" | "late" | "unsent" | "unanswered" | "spent";
/** The answers still on their way, each let through by calling it. */
let late: (() => void)[];
let reports: Report[];

const post = (path: string, visitor: string, body: object, queues = {}) =>
  request(
    site(),
    path,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (iPhone) Test",
        "CF-Connecting-IP": "203.0.113.7",
        Cookie: `mm_vid_local=${visitor}`,
      },
      body: JSON.stringify(body),
    },
    queues,
  );

const kept = async (visitor: string) =>
  (
    await env.DB.prepare(
      `SELECT COALESCE(gclid, fbclid) AS click FROM touches
       WHERE visitor_id = ?1 AND landing_key IS NOT NULL ORDER BY rowid`,
    )
      .bind(visitor)
      .all<{ click: string | null }>()
  ).results.map(({ click }) => click);

/** Each report started so far has been answered, or was lost. */
let going: Promise<unknown>[];
async function settled() {
  for (let quiet = 0; quiet < 3; quiet += 1) {
    const before = going.length;
    await Promise.allSettled(going);
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (going.length !== before) quiet = -1;
  }
}

function open(path: string, visibility: "visible" | "hidden" = "visible", leaving = true) {
  if (leaving) page.stop.abort();
  page = { target: new EventTarget(), stop: new AbortController(), visibility };
  clock += 60_000;
  vi.setSystemTime(clock);
  vi.stubGlobal("location", new URL(path, HOME));
  captureAttribution({ stop: page.stop.signal, settleMs: 0 });
}

beforeEach(async () => {
  await markDatabase();
  clock = Date.parse("2026-12-01T06:00:00.000Z");
  vi.useFakeTimers({ toFake: ["Date"], now: clock });
  page = { target: new EventTarget(), stop: new AbortController(), visibility: "visible" };
  reports = [];
  going = [];
  late = [];
  fate = () => "answered";
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
    clear: () => {
      stored.clear();
    },
  });
  vi.stubGlobal("document", {
    referrer: "",
    cookie: "",
    readyState: "complete",
    get visibilityState() {
      return page.visibility;
    },
    addEventListener: (type: string, heard: () => void) => {
      page.target.addEventListener(type, heard);
    },
    removeEventListener: (type: string, heard: () => void) => {
      page.target.removeEventListener(type, heard);
    },
  });
  vi.stubGlobal("addEventListener", (type: string, heard: () => void, options: { once: true }) => {
    page.target.addEventListener(type, heard, options);
  });
  vi.stubGlobal("fetch", (_url: string, init: { body: string }) => {
    const report = JSON.parse(init.body) as Report;
    reports.push(report);
    const became = fate();
    const unheard = became === "unsent" || became === "spent";
    const reached = unheard ? null : post("/api/landings", VISITOR, report);
    const through = became === "late" ? new Promise<void>((resolve) => late.push(resolve)) : null;
    const answer = (async () => {
      if (became === "spent") return Response.json({ ref: null });
      const answered = await reached;
      if (answered === null || became === "unanswered") throw new TypeError("Failed to fetch");
      await through;
      return answered;
    })();
    // One on its way is waited for as far as the API, never for its answer.
    going.push(became === "late" ? Promise.resolve(reached) : answer);
    return answer;
  });
});

afterEach(() => {
  page.stop.abort();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const SEEDS = [1, 2, 3];
/** The hour's reports are the API's own limit, which a run would reach. */
const newHour = () => env.DB.prepare("DELETE FROM counters").run();

it.each(SEEDS)("say the same of each landing where every report is answered (seed %i)", async (seed) => {
  const next = seeded(seed);
  for (let step = 0; step < 25; step += 1) {
    const path = PAGES[next(PAGES.length)] ?? "/";
    await newHour();
    const reportedBefore = reports.length;
    open(path);
    await settled();

    const keptBefore = (await kept(TOLD_ALL)).length;
    const landing = attributionFrom(new URL(path, HOME), "", "");
    await post("/api/landings", TOLD_ALL, { ...landing, landing_key: new Date(clock).toISOString() });
    const isNew = (await kept(TOLD_ALL)).length > keptBefore;

    expect({ step, path, isNew: reports.length > reportedBefore }).toEqual({ step, path, isNew });
  }
  expect(await kept(VISITOR)).toEqual(await kept(TOLD_ALL));
});

it.each(SEEDS)("lose and double nothing where reports and answers are lost (seed %i)", async (seed) => {
  const next = seeded(seed * 101);
  /** The ads by when each was first opened: the last touch only ever goes forward through them. */
  const opened: string[] = [];
  let furthest = -1;
  fate = () => (["answered", "answered", "unsent", "unanswered", "spent"] as const)[next(5)] ?? "answered";
  for (let step = 0; step < 25; step += 1) {
    const path = ADS[next(ADS.length)] ?? "/";
    await newHour();
    open(path);
    if (next(3) === 0) page.target.dispatchEvent(new Event("pagehide"));
    await settled();

    const click = clickOf(attributionFrom(new URL(path, HOME), "", "")) ?? "";
    if (!opened.includes(click)) opened.push(click);
    const now = opened.indexOf(clickOf(readAttribution()) ?? "");
    expect(now, `the last touch after ${path}, step ${String(step)}`).toBeGreaterThanOrEqual(furthest);
    furthest = now;

    if (next(6) === 0) {
      const lead = { name: "Karan Bhatia", mobile: "9810000002", consent: true, terms: true, turnstile_token: "token" };
      const queues = { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() };
      await post("/api/lead", VISITOR, { ...lead, attribution: readAttribution() }, queues);
    }
  }

  fate = () => "answered";
  for (const path of ADS) {
    await newHour();
    open(path);
    await settled();
  }
  expect((await kept(VISITOR)).toSorted()).toEqual(["Cj0_g1", "Cj0_g2", "Cj0_g3", "IwAR_m1", "IwAR_m2", "IwAR_m3"]);
});

const ALL_WELL = ["answered"] as const;
const SOME_LOST = ["answered", "answered", "unsent", "unanswered", "spent"] as const;
/** A second report lost takes a page shown late and a lost answer together, so those runs are more, and shorter. */
const RUNS = [
  ...SEEDS.map((seed) => ({ seed, fates: ALL_WELL, steps: 14 })),
  ...[4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((seed) => ({ seed, fates: SOME_LOST, steps: 12 })),
];

it.each(RUNS)(
  "keep a landing as seen exactly where its ad's page was on screen (seed $seed, $fates)",
  async ({ seed, fates, steps }) => {
    const next = seeded(seed * 1009);
    const seen = new Set<string>();
    fate = () => fates[next(fates.length)] ?? "answered";
    for (let step = 0; step < steps; step += 1) {
      const path = ADS[next(ADS.length)] ?? "/";
      const click = clickOf(attributionFrom(new URL(path, HOME), "", "")) ?? "";
      const becomes = (["visible", "hidden", "shown late", "shown late"] as const)[next(4)];
      await newHour();
      open(path, becomes === "visible" ? "visible" : "hidden");
      if (next(3) !== 0) await settled();
      if (becomes === "shown late") {
        page.visibility = "visible";
        page.target.dispatchEvent(new Event("visibilitychange"));
      }
      if (becomes === "visible" || becomes === "shown late") seen.add(click);
      if (next(4) === 0) page.target.dispatchEvent(new Event("pagehide"));
      await settled();
    }

    // Each ad opened once more, never on screen: what no report got through goes again, and nothing new is seen.
    fate = () => "answered";
    for (const path of ADS) {
      await newHour();
      open(path, "hidden");
      await settled();
    }
    const rows = await env.DB.prepare(
      "SELECT COALESCE(gclid, fbclid) AS click, on_screen FROM touches WHERE visitor_id = ?1 ORDER BY click",
    )
      .bind(VISITOR)
      .all();
    const every = ["Cj0_g1", "Cj0_g2", "Cj0_g3", "IwAR_m1", "IwAR_m2", "IwAR_m3"];
    expect(rows.results).toEqual(every.map((click) => ({ click, on_screen: seen.has(click) ? 1 : 0 })));
  },
);

/** 18 and 28 lose a landing's second report while its first, from another page, is still to be answered. */
const SEVERAL = [1, 2, 3, 4, 18, 28];

it.each(SEVERAL)(
  "keep it so with several pages open at once, their reports crossing (seed %i)",
  { timeout: 8000 },
  async (seed) => {
    const next = seeded(seed * 4099);
    const few = ["/try?gclid=Cj0_g1&utm_source=google&utm_medium=cpc", ...META.slice(0, 1)];
    const seen = new Set<string>();
    const tabs: { page: typeof page; click: string }[] = [];
    fate = () => (["answered", "late", "late", "unsent", "unanswered"] as const)[next(5)] ?? "answered";
    for (let step = 0; step < 14; step += 1) {
      await newHour();
      const does = next(6);
      const tab = tabs[next(Math.max(tabs.length, 1))];
      if (tab === undefined || does < 3) {
        const path = few[next(few.length)] ?? "/";
        const click = clickOf(attributionFrom(new URL(path, HOME), "", "")) ?? "";
        const visible = next(3) === 0;
        open(path, visible ? "visible" : "hidden", false);
        tabs.push({ page, click });
        if (visible) seen.add(click);
      } else if (does === 3) {
        page = tab.page;
        page.visibility = "visible";
        page.target.dispatchEvent(new Event("visibilitychange"));
        seen.add(tab.click);
      } else if (does === 4) {
        page = tab.page;
        page.target.dispatchEvent(new Event("pagehide"));
        page.stop.abort();
        tabs.splice(tabs.indexOf(tab), 1);
      } else
        late.splice(next(Math.max(late.length, 1)), 1).forEach((through) => {
          through();
        });
      if (next(3) !== 0) await settled();
    }

    // Every page left, and what was still on its way let through; then each ad opened once more, never on screen.
    for (const tab of tabs) tab.page.stop.abort();
    fate = () => "answered";
    for (const through of late.splice(0)) through();
    await settled();
    for (const path of [...few, ...few]) {
      await newHour();
      open(path, "hidden");
      await settled();
    }
    const rows = await env.DB.prepare(
      "SELECT COALESCE(gclid, fbclid) AS click, on_screen FROM touches WHERE visitor_id = ?1 ORDER BY click",
    )
      .bind(VISITOR)
      .all();
    expect(rows.results).toEqual(["Cj0_g1", "IwAR_m1"].map((click) => ({ click, on_screen: seen.has(click) ? 1 : 0 })));
  },
);
