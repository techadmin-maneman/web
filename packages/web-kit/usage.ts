// How the site and the client app tell PostHog how they are used (docs/posthog/DESIGN.md). PostHog is its own chunk
// (usage-library.ts), fetched once the page has settled and the browser is idle, so it never slows the first view;
// what the page asks of it before then waits, in order, up to MOST_WAITING calls. A chunk that never arrives, as an ad
// blocker or a lost connection leaves it, costs the page nothing. The recorder is a second chunk, fetched only for
// a session picked to be recorded. Nothing reaches PostHog's own hosts from the browser: mm-api passes it on.

import type { UsageProject } from "./usage-ids.ts";
import type { UsageLibrary } from "./usage-library.ts";

/** The class that keeps an element out of recordings: drawn as an empty box, its words never sent. */
export const NOT_RECORDED = "ph-no-capture";

export type UsageProperties = Readonly<Record<string, string | number | boolean | null>>;

export interface UsageStart {
  readonly project: UsageProject;
  /** The app's: every word on the screen masked and every picture blanked, as its screens are about the person. */
  readonly maskAllText: boolean;
}

type Call = (library: UsageLibrary) => void;

const MOST_WAITING = 50;
/** Whether this tab's session is recorded, decided once for the tab. */
const RECORDED_KEY = "mm-usage-recorded";

let library: UsageLibrary | null = null;
let waiting: Call[] = [];
let started = false;
let lost = false;
let stopped = false;

function ask(call: Call): void {
  if (library !== null) call(library);
  else if (!lost && waiting.length < MOST_WAITING) waiting.push(call);
}

function recorded(rate: number): boolean {
  try {
    const kept = sessionStorage.getItem(RECORDED_KEY);
    if (kept === "1" || kept === "0") return kept === "1";
    const chosen = Math.random() < rate;
    sessionStorage.setItem(RECORDED_KEY, chosen ? "1" : "0");
    return chosen;
  } catch {
    // Storage refused, as in a private window: chosen for this page alone.
    return Math.random() < rate;
  }
}

/**
 * How long after the page's load PostHog waits. Its parse, its start and the recorder's first copy of the page take a
 * slow phone a few hundred milliseconds; begun as soon as the page went idle they were the page's own blocking time.
 */
export const USAGE_SETTLE_MS = 5_000;

function onceSettled(then: () => void): void {
  const whenSettled = () => {
    setTimeout(() => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(then, { timeout: 3000 });
      else then();
    }, USAGE_SETTLE_MS);
  };
  if (document.readyState === "complete") whenSettled();
  else window.addEventListener("load", whenSettled, { once: true });
}

async function load(start: UsageStart): Promise<void> {
  const record = recorded(start.project.recordingRate);
  if (record) await import("./usage-recorder.ts");
  const { startLibrary } = await import("./usage-library.ts");
  const arrived = startLibrary({ ...start, ownOrigin: location.origin, record, optedOut: stopped });
  library = arrived;
  for (const call of waiting) call(arrived);
  waiting = [];
}

/** Starts PostHog once the page has settled. Asked again, it does nothing. */
export function startUsage(start: UsageStart): void {
  if (started) return;
  started = true;
  onceSettled(() => {
    load(start).catch(() => {
      lost = true;
      waiting = [];
    });
  });
}

export function captureUsage(name: string, properties?: UsageProperties): void {
  if (!stopped) {
    ask((running) => {
      running.capture(name, properties);
    });
  }
}

/** Joins this browser's visits to a person, by the key the API handed out (never their ID). */
export function identifyUsage(key: string): void {
  if (!stopped) {
    ask((running) => {
      running.identify(key);
    });
  }
}

/** Stops capture and recording at once, and drops what was waiting. */
export function stopUsage(): void {
  stopped = true;
  waiting = [];
  library?.stop();
}

export function resumeUsage(): void {
  stopped = false;
  library?.resume();
}

/** A new anonymous person in this browser: the last one's visits are not joined to whoever comes next. */
export function forgetUsage(): void {
  if (library !== null) {
    library.forget();
    return;
  }
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (const key of Object.keys(storage)) if (key.startsWith("ph_")) storage.removeItem(key);
    } catch {
      // Storage refused: PostHog kept nothing there either.
    }
  }
}
