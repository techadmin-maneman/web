// Where this visitor came from (docs/decisions/0288-attribution-and-conversions.md), kept in this browser for as long
// as the site's visitor cookie lasts: their first landing, and their latest that a campaign put something in, which a
// plain visit later never replaces, nor a page opened again with a click they came by. Each such landing is reported to
// the API, which keeps it as the visitor's touch and answers the reference their WhatsApp message ends with: once the
// page has loaded, so no report holds up its first paint, or as the page goes where the visitor leaves first. A report
// says whether the page was ever on screen; a landing told as not is told again once its page is shown. A
// friend's or a partner's code in ?ref is remembered as the invite /book carries (./remembered-invite.ts). Storage a
// browser refuses keeps nothing, and every page works without it.

import { CODE_PATTERN } from "@rules/config/invite-codes.ts";
import { REF_PATTERN } from "@rules/config/ref-tokens.ts";
import { consentAnswer } from "./analytics.ts";
import type { Attribution } from "./api.ts";
import { sendDecline, sendLanding } from "./landing-api.ts";
import { attributionFrom, carriesCampaign, clickOf, sameAd, withMetaCookies } from "./attribution.ts";
import { rememberInvite } from "./remembered-invite.ts";

const FIRST = "mm_first_touch";
const LAST = "mm_last_touch";
const FBCLID = "mm_fbclid";
const REF = "mm_ref";
/** The latest campaign landing's moment, while the API has not answered it: sent again from a later page. */
const LAST_UNHEARD = "mm_last_unheard";
/** A Decline on the cookie bar the API has not yet heard of. */
const DECLINE_UNSENT = "mm_decline_unsent";

/** The longest the reports wait for the page's load, which a slow ad tag can hold up. */
const LOAD_WAIT_MS = 3000;
/**
 * How long a page settles once loaded before it reports: so the report starts after the page's first paint however
 * fast it drew. Lighthouse counts every request started before that paint; one second clears it with room.
 */
const SETTLE_MS = 1000;

/** What a test may set: the page's listeners taken away after it, and no settling to wait out. */
interface Capture {
  readonly stop?: AbortSignal | undefined;
  readonly settleMs?: number;
}

/** 13 months, as the visitor cookie lasts. */
const KEPT_MS = 396 * 86_400_000;
const stillKept = (at: string): boolean => Date.now() - Date.parse(at) <= KEPT_MS;

interface Kept {
  readonly touch: Attribution;
  readonly at: string;
  /** Whether its page was ever on screen; none on one kept before pages said. */
  readonly seen?: boolean | undefined;
  /** On the last touch, the ones it replaced, so an old ad's tab opened again never takes its place. */
  readonly before?: readonly Replaced[];
}

/** A last touch a later one replaced: its click, and what else is kept of its landing, unheard until the API answers. */
interface Replaced {
  readonly click: string;
  readonly at: string;
  readonly seen?: boolean | undefined;
  readonly unheard?: boolean;
}

/** The landings a last touch replaced, each for as long as a touch is kept. */
const replacedBy = (last: Kept | null): readonly Replaced[] => (last?.before ?? []).filter(({ at }) => stillKept(at));

/** What the landing after this one keeps of it and of those before it. */
function replaced(last: Kept): readonly Replaced[] {
  const click = clickOf(last.touch);
  const before = replacedBy(last).filter((each) => each.click !== click);
  if (click === undefined) return before;
  return [...before, { click, at: last.at, seen: last.seen, unheard: unheardAt() === last.at }];
}

/**
 * Marks a landing on screen wherever it is kept now, and to be told again: as the last touch, or as one replaced. One kept
 * as neither is told by its own page alone, so another ad's mark is never lost to it.
 */
function noteSeen(at: string): void {
  const first = kept(FIRST);
  if (first?.at === at) keep(FIRST, JSON.stringify({ ...first, seen: true }));
  const last = kept(LAST);
  if (last?.at === at) {
    keep(LAST, JSON.stringify({ ...last, seen: true }));
    keep(LAST_UNHEARD, at);
  } else if (last?.before?.some((each) => each.at === at) === true) {
    const before = last.before.map((each) => (each.at === at ? { ...each, seen: true, unheard: true } : each));
    keep(LAST, JSON.stringify({ ...last, before }));
  }
}

/** Marks a replaced landing answered, on the last touch as it is kept now: another tab may have landed since. */
function heardOf(at: string): void {
  const last = kept(LAST);
  if (last?.before?.some((each) => each.at === at) !== true) return;
  const before = last.before.map((each) => (each.at === at ? { ...each, unheard: false } : each));
  keep(LAST, JSON.stringify({ ...last, before }));
}

function kept(key: string): Kept | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (typeof stored !== "object" || stored === null || !("touch" in stored) || !("at" in stored)) return null;
    const { at } = stored as { at: unknown };
    if (typeof at !== "string" || !stillKept(at)) return null;
    return stored as Kept;
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept nowhere: the API's own record of the touch stands.
  }
}

function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing was kept to forget.
  }
}

function declineUnsent(): boolean {
  try {
    return localStorage.getItem(DECLINE_UNSENT) !== null;
  } catch {
    return false;
  }
}

/**
 * Tells the API the visitor declined the cookie bar, so nothing their browser's touches kept for Meta is sent, nor
 * anything a landing reported later keeps: at once, outliving the page. Kept in the browser until the API has heard
 * it, and sent again from the next page: a Decline lost offline is never lost.
 */
export async function reportDeclined(): Promise<void> {
  keep(DECLINE_UNSENT, "1");
  const going = [...reporting];
  const heard = await sendDecline();
  // A landing report going as the visitor declined can reach the API after the Decline: it goes again once they have.
  const again = going.length === 0 ? heard : (await Promise.all(going), await sendDecline());
  if (heard && again) forget(DECLINE_UNSENT);
}

/** The landing reports going now: a Decline is sent again once they have answered. */
const reporting = new Set<Promise<unknown>>();

/** The reference this visitor's WhatsApp message ends with, once the API has given one. */
export function visitorRef(): string | null {
  try {
    const ref = localStorage.getItem(REF);
    return ref !== null && REF_PATTERN.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

/** The visitor's answer to the cookie bar, as the API is told it: none while they have not answered. */
const withConsent = (touch: Attribution): Attribution => {
  const answer = consentAnswer();
  return answer === null ? touch : { ...touch, ad_consent: answer };
};

/** Whether the browser now keeps a landing as seen, whichever page of it was. */
function keptAsSeen(at: string): boolean {
  const last = kept(LAST);
  return [kept(FIRST), last, ...(last?.before ?? [])].some((each) => each?.at === at && each.seen === true);
}

/** A landing this page has to tell of: `seen` as it stands, and as the API last answered it. */
interface Due {
  readonly touch: Attribution;
  readonly at: string;
  seen: boolean | undefined;
  answered?: { readonly seen: boolean | undefined };
}

const owed = (each: Due): boolean => each.answered === undefined || each.answered.seen !== each.seen;

/**
 * Reports a landing to the API, outliving the page where it is `leaving`, and keeps its reference; whether the API kept
 * the touch. Only a page's last word is kept alive: a request so sent counts against the page's first paint.
 */
async function report(landed: Due, leaving = false): Promise<boolean> {
  const { seen } = landed;
  const touch = withMetaCookies(landed.touch, document.cookie);
  const onScreen = seen === undefined ? {} : { on_screen: seen };
  const sending = sendLanding({ ...withConsent(touch), landing_key: landed.at, ...onScreen }, leaving);
  reporting.add(sending);
  const ref = await sending;
  reporting.delete(sending);
  if (ref === null) return false;
  keep(REF, ref);
  landed.answered = { seen };
  // Shown since, here or in another view of the page: what was answered is no longer all there is to tell.
  if (seen !== true && keptAsSeen(landed.at)) return true;
  if (unheardAt() === landed.at) forget(LAST_UNHEARD);
  heardOf(landed.at);
  return true;
}

function unheardAt(): string | null {
  try {
    return localStorage.getItem(LAST_UNHEARD);
  } catch {
    return null;
  }
}

/**
 * Runs on every page, before the analytics tags tidy the address: keeps this landing as the first or the last touch
 * where it is one, and reports it after the page has loaded and settled, and as it goes what was not yet answered.
 * While no reference is kept, the first report never arrived or the API kept nothing, so the first landing goes again before anything else, which
 * keeps the visitor's first touch their first on the API too. A Decline an earlier page could not send goes at once.
 */
export function captureAttribution({ stop, settleMs = SETTLE_MS }: Capture = {}): void {
  const touch = attributionFrom(new URL(location.href), document.referrer, document.cookie);
  if (touch.fbclid !== undefined) keep(FBCLID, JSON.stringify({ fbclid: touch.fbclid, at: new Date().toISOString() }));
  if (touch.ref !== undefined && CODE_PATTERN.test(touch.ref)) rememberInvite(touch.ref);
  const landed: Kept = { touch, at: new Date().toISOString(), seen: onScreen() };
  const keptFirst = kept(FIRST);
  const keptLast = kept(LAST);
  const before = replacedBy(keptLast);
  const clicks = [keptFirst, keptLast].map((each) => each?.touch && clickOf(each.touch));
  const again = keptLast !== null && sameAd(touch, keptLast.touch, [...clicks, ...before.map(({ click }) => click)]);
  const campaign = carriesCampaign(touch) && !again;
  // An earlier page's campaign landing the API never answered goes again, under its own key, so it is kept once.
  const unheard = keptLast !== null && keptLast.at === unheardAt() ? keptLast : null;
  // So does one a later ad replaced, once its page is opened again.
  const reopened = again ? before.find(({ click }) => click === clickOf(touch)) : undefined;
  const lost = reopened?.unheard === true && carriesCampaign(touch);
  if (keptFirst === null) keep(FIRST, JSON.stringify(landed));
  // The first touch lapses before the last: the ad last landed from stays, whatever page is opened then.
  if (campaign || (keptFirst === null && keptLast === null)) {
    keep(LAST, JSON.stringify(keptLast === null ? landed : { ...landed, before: replaced(keptLast) }));
    keep(LAST_UNHEARD, landed.at);
  }
  if (declineUnsent()) void reportDeclined();
  /** What is due, oldest first, each landing once. */
  const due: Due[] = [];
  const owe = ({ touch: from, at, seen }: Kept) => {
    if (!due.some((each) => each.at === at)) due.push({ touch: from, at, seen });
  };
  if (keptFirst !== null && visitorRef() === null) owe(keptFirst);
  if (lost) owe({ ...reopened, touch });
  if (unheard !== null) owe(unheard);
  const isNew = keptFirst === null || campaign;
  if (isNew) owe(landed);
  /** The landings this page is, never yet on screen: a new one, and the ad's it opens again. */
  const own = [isNew ? landed : null, again ? openedAgain(touch, [keptLast, keptFirst], reopened) : null];
  const unseen = own.filter((each) => each !== null).filter(({ seen }) => seen === false);

  let telling = Promise.resolve();
  let waiting = due.length > 0;
  const tell = () => {
    if (stop?.aborted === true) return;
    waiting = false;
    // Oldest first, each once the one before was kept.
    telling = telling.then(async () => {
      for (const each of due.filter(owed)) if (!(await report(each))) return;
    });
  };
  if (waiting) afterLoad(tell, { stop, settleMs });
  if (unseen.length > 0) {
    onceOnScreen(() => {
      for (const each of unseen) {
        noteSeen(each.at);
        owe(each);
      }
      for (const each of due) if (unseen.some(({ at }) => at === each.at)) each.seen = true;
      // Settled from now where the first telling is over: a page draws nothing while it is hidden.
      if (!waiting) afterLoad(tell, { stop, settleMs });
    }, stop);
  }
  if (due.length === 0 && unseen.length === 0) return;
  addEventListener(
    "pagehide",
    () => {
      // What the API has not answered yet goes as the page does; one it had already is kept once.
      for (const each of due.filter(owed)) void report(each, true);
    },
    once(stop),
  );
}

/** The landing an ad's page opened again is, as it was kept: by its click, else by the ad's tags the last one. */
function openedAgain(touch: Attribution, landings: readonly (Kept | null)[], replacedOne?: Replaced): Kept | null {
  if (replacedOne !== undefined) return { ...replacedOne, touch };
  const click = clickOf(touch);
  const those = landings.filter((each) => each !== null);
  return those.find((each) => click === undefined || clickOf(each.touch) === click) ?? null;
}

const onScreen = (): boolean => document.visibilityState === "visible";

/** Runs as the page is first on screen: at once where it is already. */
function onceOnScreen(run: () => void, stop?: AbortSignal): void {
  if (onScreen()) {
    run();
    return;
  }
  const look = () => {
    if (!onScreen() || stop?.aborted === true) return;
    document.removeEventListener("visibilitychange", look);
    run();
  };
  document.addEventListener("visibilitychange", look);
}

/** A listener heard once, and taken away early where `stop` says. */
const once = (stop?: AbortSignal): AddEventListenerOptions =>
  stop === undefined ? { once: true } : { once: true, signal: stop };

/**
 * Runs once the page has loaded, or after LOAD_WAIT_MS where an ad tag holds its load up, has settled, and the browser
 * is free, three seconds later at most, or at the visitor's first tap or key: so a report never counts against the
 * page's first paint.
 */
function afterLoad(run: () => void, { stop, settleMs = SETTLE_MS }: Capture): void {
  let loaded = false;
  let freed = false;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const whenFree = () => {
    if (freed || stop?.aborted === true) return;
    freed = true;
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 0);
  };
  const start = () => {
    if (loaded || stop?.aborted === true) return;
    loaded = true;
    settling = setTimeout(whenFree, settleMs);
  };
  // A visitor's first tap or key comes after the page has painted: the reports need wait no longer, settling or not.
  const now = () => {
    clearTimeout(settling);
    whenFree();
  };
  addEventListener("pointerdown", now, once(stop));
  addEventListener("keydown", now, once(stop));
  if (document.readyState === "complete") {
    start();
    return;
  }
  addEventListener("load", start, once(stop));
  const wait = setTimeout(start, LOAD_WAIT_MS);
  stop?.addEventListener("abort", () => {
    clearTimeout(wait);
    clearTimeout(settling);
  });
}

/**
 * Where this visit came from, as a form sends it: the latest campaign's landing, else the first, with Meta's cookies
 * as the browser holds them now.
 */
function keptFbclid(): string | undefined {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(FBCLID) ?? "null");
    if (typeof stored !== "object" || stored === null || !("fbclid" in stored) || !("at" in stored)) return undefined;
    const { fbclid, at } = stored;
    if (typeof fbclid !== "string" || typeof at !== "string" || !stillKept(at)) return undefined;
    return fbclid;
  } catch {
    return undefined;
  }
}

export function readAttribution(): Attribution | undefined {
  const base = (kept(LAST) ?? kept(FIRST))?.touch;
  const fbclid = base?.fbclid ?? keptFbclid();
  let touch: Attribution | undefined;
  if (base !== undefined) {
    touch = { ...base, ...(fbclid === undefined ? {} : { fbclid }) };
  } else if (fbclid !== undefined) {
    touch = { fbclid };
  }
  return touch === undefined ? undefined : withConsent(withMetaCookies(touch, document.cookie));
}
