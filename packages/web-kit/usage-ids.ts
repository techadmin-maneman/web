// PostHog's project for each environment. There is one, production's: local and staging load the library with a
// token that names no project, and their mm-api's forwarder sends nothing on, so staging never feeds production's
// numbers (docs/posthog/DESIGN.md, 5.1). A project's token is public, as GA4's IDs are.

export interface UsageProject {
  readonly token: string;
  /** The share of sessions recorded, decided once for each tab. */
  readonly recordingRate: number;
  /** Whether a browser run by a program (a test's) is measured. PostHog leaves such browsers out unless told to. */
  readonly keepBots: boolean;
}

const NOT_SENT: UsageProject = { token: "phc_not_sent", recordingRate: 1, keepBots: true };

export const USAGE_PROJECTS: Readonly<Record<"local" | "staging" | "production", UsageProject>> = {
  local: NOT_SENT,
  staging: NOT_SENT,
  // Half of the sessions, to stay inside the free plan's 5,000 recordings a month (docs/posthog/SPIKE.md).
  production: { token: "phc_t573Jn6kWt9jKXEGVgwzWSSvG4j4EU2LnEbyfLVHn8ZY", recordingRate: 0.5, keepBots: false },
};
