// PostHog itself, loaded as its own chunk once the page has settled (usage.ts). The slim build with only what we use:
// page views, clicks, rage and dead clicks, and session recording, nothing loaded from PostHog at run time
// (docs/posthog/SPIKE.md). Every masking option is set here, as PostHog's project settings fill in any left unset.

import { PostHog, type CaptureResult, type PostHogConfig } from "posthog-js/dist/module.slim.no-external.js";
import { AnalyticsExtensions, SessionReplayExtensions } from "posthog-js/dist/extension-bundles.js";
import { NOT_RECORDED, type UsageProperties, type UsageStart } from "./usage.ts";
import { cleanUsageEvent } from "./usage-address.ts";

export interface LibraryStart extends UsageStart {
  readonly ownOrigin: string;
  /** Whether this session is recorded: its recorder has been loaded already. */
  readonly record: boolean;
  /** Whether the visitor declined before the library arrived. */
  readonly optedOut: boolean;
  /** The path of the page whose first view was told before the library arrived (usage-first-view.ts); null for none. */
  readonly viewed: string | null;
}

/** What the usage module asks of the library once it has arrived. */
export interface UsageLibrary {
  capture(name: string, properties?: UsageProperties): void;
  identify(key: string): void;
  stop(): void;
  resume(): void;
  forget(): void;
}

const APP_BLOCKED = ["img", "video", "canvas", "picture", `.${NOT_RECORDED}`];
// The try-on draws the visitor's photograph on a canvas.
const SITE_BLOCKED = [`.${NOT_RECORDED}`, "canvas"];

/** Whether an event is the library's own first view of a page whose first view was told already: asked of each. */
function toldAlready(viewed: string | null): (event: CaptureResult) => boolean {
  let told = viewed;
  return ({ event, properties }) => {
    if (told === null || event !== "$pageview") return false;
    const again = properties.$pathname === told;
    told = null;
    return again;
  };
}

export function libraryOptions(start: LibraryStart): Partial<PostHogConfig> {
  const { project, maskAllText, ownOrigin, record, optedOut, viewed } = start;
  const told = toldAlready(viewed);
  return {
    api_host: `${ownOrigin}/api/usage`,
    defaults: "2026-08-30",
    persistence: "localStorage",
    person_profiles: "identified_only",
    opt_out_useragent_filter: project.keepBots,
    opt_out_capturing_by_default: optedOut,
    autocapture: { dom_event_allowlist: ["click"] },
    rageclick: true,
    capture_dead_clicks: true,
    capture_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_feature_flags: true,
    disable_external_dependency_loading: true,
    enable_recording_console_log: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    mask_personal_data_properties: true,
    disable_session_recording: !record,
    session_recording: {
      maskAllInputs: true,
      maskTextSelector: maskAllText ? "*" : `.${NOT_RECORDED}`,
      blockSelector: (maskAllText ? APP_BLOCKED : SITE_BLOCKED).join(", "),
      maskAllElementAttributes: maskAllText,
      // Each recorded change as plain JSON inside the request, which is gzipped whole: the masking tests read it.
      compress_events: false,
      recordHeaders: false,
      recordBody: false,
    },
    before_send: (event) => (told(event) ? null : cleanUsageEvent(event, ownOrigin)),
    __extensionClasses: {
      ...SessionReplayExtensions,
      autocapture: AnalyticsExtensions.autocapture,
      historyAutocapture: AnalyticsExtensions.historyAutocapture,
      deadClicksAutocapture: AnalyticsExtensions.deadClicksAutocapture,
    },
  };
}

export function startLibrary(start: LibraryStart): UsageLibrary {
  const posthog = new PostHog();
  posthog.init(start.project.token, libraryOptions(start));
  /**
   * The visitor's answer is ours to keep (the cookie bar's, the app's switch), and PostHog's own record of it gives way
   * to it: the record an earlier page left, and the default a reset falls back to. No event says so.
   */
  const answer = (out: boolean) => {
    if (out === posthog.has_opted_out_capturing()) return;
    if (out) posthog.opt_out_capturing();
    else posthog.opt_in_capturing({ captureEventName: false });
  };
  answer(start.optedOut);
  return {
    capture: (name, properties) => posthog.capture(name, properties),
    identify: (key) => {
      posthog.identify(key);
    },
    stop: () => {
      answer(true);
      posthog.stopSessionRecording();
    },
    resume: () => {
      answer(false);
      if (start.record) posthog.startSessionRecording();
    },
    // A new anonymous person in this browser, its device's ID included: the last one's visits are not joined to it.
    forget: () => {
      const out = posthog.has_opted_out_capturing();
      posthog.reset(true);
      answer(out);
    },
  };
}
