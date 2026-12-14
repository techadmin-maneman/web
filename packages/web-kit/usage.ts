// How the site and the client app tell PostHog how they are used (docs/posthog/DESIGN.md). PostHog is its own chunk
// (usage-library.ts), fetched once the page has settled and the browser is idle, so it never slows the first view;
// what the page asks of it before then waits, in order, up to MOST_WAITING calls. A chunk that never arrives, as an ad
// blocker or a lost connection leaves it, costs the page nothing. The recorder is a second chunk, fetched only for
// a session picked to be recorded; one that has not arrived in time leaves it measured and unrecorded. Nothing reaches
// PostHog's own hosts from the browser: mm-api passes it on.
//
// The site tells the page's first view itself, from a small chunk of its own a second after the load
// (usage-first-view.ts), so a visitor who leaves before PostHog arrives is counted all the same.

import type { tellFirstView } from "./usage-first-view.ts";
import type { UsageProject } from "./usage-ids.ts";
import type { UsageLibrary } from "./usage-library.ts";

/** The class that keeps an element out of recordings: drawn as an empty box, its words never sent. */
export const NOT_RECORDED = "ph-no-capture";

export type UsageProperties = Readonly<Record<string, string | number | boolean | null>>;

export interface UsageStart {
  readonly project: UsageProject;
  /** The app's: every word on the screen masked and every picture blanked, as its screens are about the person. */
  readonly maskAllText: boolean;
  /**
   * The site's: whether the visitor has declined, read afresh as they are about to be told of: a page the browser
   * brings back may not have heard yet that they declined on another.
   */
  readonly declined?: () => boolean;
  /** The site's: what tells the page's first view before PostHog arrives. None for the app. */
  readonly firstView?: FirstView;
}

interface FirstView {
  readonly chunk: () => Promise<{ readonly tellFirstView: typeof tellFirstView }>;
  /** Whether this browser is still joined to whom it was as the page opened, who may be let go on another page. */
  readonly sameVisitor: () => boolean;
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
/** The path of the page whose first view was told before PostHog arrived, for PostHog to leave out. */
let viewed: string | null = null;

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

/** How long after the load the first view waits: as long as the landing's report to our API (site/src/lib/visit.ts). */
export const FIRST_VIEW_SETTLE_MS = 1_000;

/** The longest the first view waits for the load, which a slow ad tag can hold up, as that report does. */
const FIRST_VIEW_LOAD_WAIT_MS = 3_000;

function onceSettled(then: () => void, settleMs: number, loadWaitMs?: number): void {
  let loaded = false;
  const whenLoaded = () => {
    if (loaded) return;
    loaded = true;
    setTimeout(() => {
      if ("requestIdleCallback" in window) window.requestIdleCallback(then, { timeout: 3000 });
      else then();
    }, settleMs);
  };
  if (document.readyState === "complete") {
    whenLoaded();
    return;
  }
  window.addEventListener("load", whenLoaded, { once: true });
  if (loadWaitMs !== undefined) setTimeout(whenLoaded, loadWaitMs);
}

async function tellView({ project, declined, firstView }: UsageStart): Promise<void> {
  if (firstView === undefined) return;
  const { tellFirstView } = await firstView.chunk();
  const mayTell = () => !stopped && declined?.() !== true && firstView.sameVisitor();
  // PostHog arrived first and told its own, or the visitor declined meanwhile.
  if (library !== null || !mayTell()) return;
  viewed = tellFirstView(project, location.origin, () => viewed !== null && mayTell());
}

/** How long the recorder may take to arrive before PostHog starts without it. */
const RECORDER_WAIT_MS = 10_000;

function recorderArrives(): Promise<boolean> {
  return new Promise((resolve) => {
    setTimeout(resolve, RECORDER_WAIT_MS, false);
    import("./usage-recorder.ts").then(
      () => {
        resolve(true);
      },
      () => {
        resolve(false);
      },
    );
  });
}

async function load(start: UsageStart): Promise<void> {
  const record = recorded(start.project.recordingRate) && (await recorderArrives());
  const { startLibrary } = await import("./usage-library.ts");
  const optedOut = stopped || start.declined?.() === true;
  const arrived = startLibrary({ ...start, ownOrigin: location.origin, record, optedOut, viewed });
  library = arrived;
  for (const call of waiting) call(arrived);
  waiting = [];
}

/** Starts PostHog once the page has settled. Asked again, it does nothing. */
export function startUsage(start: UsageStart): void {
  if (started) return;
  started = true;
  onceSettled(
    () => {
      tellView(start).catch(() => {
        // The chunk never came: the first view is PostHog's to tell.
      });
    },
    FIRST_VIEW_SETTLE_MS,
    FIRST_VIEW_LOAD_WAIT_MS,
  );
  onceSettled(() => {
    load(start).catch(() => {
      lost = true;
      waiting = [];
    });
  }, USAGE_SETTLE_MS);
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
  viewed = null;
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
