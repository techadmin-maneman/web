// The client's use of the site and the app, on their page and beside their chat (ADR 0366). No design draws it; every
// word here is ours.

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const siteUse = {
  title: "Site and app use",
  cohorts: "Cohorts",
  latest: "Latest",
  none: "None",
  notMeasured: "App use isn’t measured. They turned it off in the app.",
  unread: "PostHog can’t be reached.",
  recording: "Watch the recording",
  /** Read after it, to tell one recording from another: " · Entered a pincode, 6 Dec, 10:15 am". */
  recordingOf: (action: string, when: string) => keptWhole(` · ${action}, ${when}`),
  posthog: "Open in PostHog",
  /** Care's newest action and when it was: "Entered a pincode · 6 Dec, 10:15 am". */
  action: (name: string, when: string) => keptWhole(`${name} · ${when}`),
} as const;
