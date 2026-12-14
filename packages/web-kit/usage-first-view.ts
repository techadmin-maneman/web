// A page's first view, told to PostHog before PostHog itself arrives (./usage.ts), which is some seconds after the
// page has loaded: a visitor who left sooner was never counted, and most who come from an ad do. It is the library's
// own $pageview, made by the library's own code for an event's properties and sent as it sends a batch, in a chunk a
// tenth of the size.
//
// The visitor, their session and what brought them are kept where the library keeps them, under its own names, so the
// library goes on from them once it arrives, and so does the next page; it then leaves out its own first view of this
// page (./usage-library.ts). Nothing is told of a page not on show, which the library waits for too; by a browser run by
// a program, where the project leaves those out; or where the browser refuses storage, as the library could not go on
// under the same visitor.

import { isLikelyBot } from "@posthog/browser-common/utils/blocked-uas";
import {
  CAMPAIGN_PARAMS,
  getCampaignParams,
  getEventProperties,
  getPersonInfo,
  getPersonPropsFromInfo,
  getReferrerInfo,
  getSearchInfo,
} from "@posthog/browser-common/utils/event-utils";
import { uuidv7 } from "@posthog/browser-common/utils/uuidv7";
import { cleanUsageEvent, withoutSearched } from "./usage-address.ts";
import type { UsageProject } from "./usage-ids.ts";

/** A session ends after half an hour with nothing done, or a day, as the library's does. */
const SESSION_IDLE_MS = 30 * 60_000;
const SESSION_MOST_MS = 24 * 60 * 60_000;

/** How long a try may take: longer than mm-api waits on PostHog (src/routes/public/usage-forward.ts). */
const SENT_WITHIN_MS = 15_000;

/** How long after each try that did not arrive it is sent again, doubling as the library's own queue does. */
const AGAIN_AFTER_MS = [3_000, 6_000, 12_000, 24_000, 48_000];

/** An address someone came by, and the page that sent them. */
type CameBy = ReturnType<typeof getPersonInfo>;

/** What the library keeps of a visitor in this browser, by its own names (posthog-js, lib/src/constants.js). */
interface Kept {
  readonly distinct_id?: string;
  readonly $device_id?: string;
  readonly $user_state?: "anonymous" | "identified";
  /** The session: when something was last done in it, its ID, and when it began. */
  readonly $sesid?: readonly [number | null, string | null, number | null];
  /** How the visitor first came, and how they came to the session named. */
  readonly $initial_person_info?: CameBy;
  readonly $client_session_props?: { readonly sessionId: string; readonly props: CameBy };
}

type Properties = Record<string, unknown>;

interface Visitor {
  readonly id: string;
  readonly deviceId: string;
  readonly session: string;
  readonly identified: boolean;
  /** What the library says on each of its events of what brought them: to this tab, and to the session. */
  readonly cameBy: Properties;
}

/** As the library is set up (./usage-library.ts): click IDs masked, no fragment. */
const cameByNow = (): CameBy => getPersonInfo(true, undefined, true);

function sessionOf(kept: Kept, now: number): { readonly id: string; readonly began: number } {
  const [active = null, id = null, began = null] = kept.$sesid ?? [];
  const goesOn =
    active !== null && id !== null && began !== null && now - active < SESSION_IDLE_MS && now - began < SESSION_MOST_MS;
  return goesOn ? { id, began } : { id: uuidv7(), began: now };
}

const given = (properties: Properties): Properties =>
  Object.fromEntries(Object.entries(properties).filter(([, value]) => Boolean(value)));

/** What the library keeps of what brought a tab: the ad, the first site, and the search engine. */
const BROUGHT_BY = [...CAMPAIGN_PARAMS, "$referrer", "$referring_domain", "$search_engine"];

/** What brought this tab, kept for its next pages: this page's ad or search engine over an earlier one's. */
function broughtTab(key: string): Properties {
  const before = (JSON.parse(sessionStorage.getItem(key) ?? "null") ?? {}) as Properties;
  const ad = getCampaignParams(undefined, true);
  const kept: Properties = {
    ...getReferrerInfo(),
    ...before,
    ...withoutSearched(getSearchInfo()),
    ...(Object.values(ad).some(Boolean) ? ad : {}),
  };
  sessionStorage.setItem(key, JSON.stringify(kept));
  return given(Object.fromEntries(BROUGHT_BY.map((name) => [name, kept[name]])));
}

/** How the session began, as the library names it. */
function sessionEntry(cameBy: CameBy): Properties {
  const { $current_url: url, ...rest } = getPersonPropsFromInfo(cameBy, true, true) as Properties;
  return Object.fromEntries(
    Object.entries(given({ url, ...rest })).map(([name, value]) => [
      `$session_entry_${name.replace(/^\$/, "")}`,
      value,
    ]),
  );
}

/** The visitor and their session, kept for the library to go on under; null where the browser refuses storage. */
function visitorNow(token: string, now: number): Visitor | null {
  const key = `ph_${token}_posthog`;
  try {
    const before = (JSON.parse(localStorage.getItem(key) ?? "null") ?? {}) as Kept;
    const id = before.distinct_id ?? uuidv7();
    const session = sessionOf(before, now);
    const began = before.$client_session_props;
    const entry = began?.sessionId === session.id ? began : { sessionId: session.id, props: cameByNow() };
    const kept = {
      $device_id: id,
      $user_state: "anonymous",
      $initial_person_info: cameByNow(),
      ...before,
      distinct_id: id,
      $sesid: [now, session.id, session.began],
      $client_session_props: entry,
    } satisfies Kept;
    const cameBy = { ...broughtTab(key), ...sessionEntry(entry.props) };
    localStorage.setItem(key, JSON.stringify(kept));
    const { $device_id: deviceId, $user_state: state } = kept;
    return { id, deviceId, session: session.id, identified: state === "identified", cameBy };
  } catch {
    return null;
  }
}

/** Whether PostHog has the batch, or refuses it for good: one it could not take now is sent again, as a lost one is. */
async function settled(url: string, batch: object): Promise<boolean> {
  const giveUp = new AbortController();
  const late = setTimeout(() => {
    giveUp.abort();
  }, SENT_WITHIN_MS);
  try {
    // When it is sent as well as when it was made, by which PostHog puts a wrong clock right.
    const body = JSON.stringify({ ...batch, sent_at: new Date().toISOString() });
    const headers = { "Content-Type": "application/json" };
    const answer = await fetch(url, { method: "POST", headers, body, keepalive: true, signal: giveUp.signal });
    // Read to its end: one left unread keeps the request open, and Lighthouse then waits on into PostHog's own start.
    await answer.text();
    return answer.status < 500 && answer.status !== 429;
  } catch {
    return false;
  } finally {
    clearTimeout(late);
  }
}

/** The time to the next try, cut short as the page goes: what waits then is sent at once, or never. */
function untilNext(ms: number): Promise<void> {
  return new Promise((due) => {
    const next = () => {
      clearTimeout(timer);
      removeEventListener("pagehide", next);
      due();
    };
    const timer = setTimeout(next, ms);
    addEventListener("pagehide", next);
  });
}

async function send(url: string, batch: object, stillTold: () => boolean): Promise<void> {
  for (const again of [...AGAIN_AFTER_MS, null]) {
    if ((await settled(url, batch)) || again === null) return;
    await untilNext(again);
    if (!stillTold()) return;
  }
}

/**
 * Tells PostHog of this page's view, outliving the page; the path told of, or null where nothing was. One that does not
 * arrive is sent again, the same event, while `stillTold`: not once the visitor has declined since.
 */
export function tellFirstView(project: UsageProject, ownOrigin: string, stillTold: () => boolean): string | null {
  if (document.visibilityState !== "visible" || (!project.keepBots && isLikelyBot(navigator, []))) return null;
  const now = Date.now();
  const visitor = visitorNow(project.token, now);
  if (visitor === null) return null;
  const event = cleanUsageEvent(
    {
      uuid: uuidv7(),
      event: "$pageview",
      timestamp: new Date(now).toISOString(),
      properties: {
        // Google's own app named too, as the library names it.
        ...getEventProperties(true, undefined, true, true),
        ...visitor.cameBy,
        $lib: "web",
        // The shared code's own, and not the library's, which is not here to ask.
        $lib_version: undefined,
        title: document.title,
        token: project.token,
        distinct_id: visitor.id,
        $device_id: visitor.deviceId,
        $session_id: visitor.session,
        $is_identified: visitor.identified,
        // An anonymous visitor makes no person, as the library's person_profiles has it.
        $process_person_profile: visitor.identified,
        told_before_library: true,
      },
    },
    ownOrigin,
  );
  void send(`${ownOrigin}/api/usage/e/`, { api_key: project.token, batch: [event] }, stillTold);
  return location.pathname;
}
