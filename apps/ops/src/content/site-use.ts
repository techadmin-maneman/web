// The client's use of the site and the app, on their page and beside their chat (docs/posthog/DESIGN.md). No design
// draws it; every word here is ours.

export const siteUse = {
  title: "Site and app use",
  cohorts: "Cohorts",
  latest: "Latest",
  none: "None",
  noActions: "Nothing yet.",
  notMeasured: "They turned this off in the app.",
  unread: "PostHog can’t be reached. Try again shortly.",
  recording: "Recording",
  recordingOf: (action: string) => `Watch the recording of ${action}`,
  posthog: "Open in PostHog",
  /** An action and when it was: "Entered a pincode · 6 Dec, 10:15 am". */
  action: (name: string, when: string) => `${name} · ${when}`,
} as const;
