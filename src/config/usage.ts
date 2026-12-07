// Where PostHog is, for the forwarder that carries the site's and the app's usage to it
// (src/routes/public/usage-forward.ts) and for what the Worker asks of its API. Its EU hosts alone: the project is in
// its EU region (docs/posthog/SPIKE.md).

/** Where events and recordings are sent. */
export const POSTHOG_INGEST = "https://eu.i.posthog.com";

/** Where the library asks for the project's settings. */
const POSTHOG_ASSETS = "https://eu-assets.i.posthog.com";

/** PostHog's own API, which a personal key calls: cohorts, queries, forgetting a person. */
export const POSTHOG_API = "https://eu.posthog.com";

export const POSTHOG_PROJECT_ID = 384810;

export interface UsagePath {
  readonly method: "get" | "post";
  /** Under /api/usage on our hosts, and the same path on PostHog's. */
  readonly path: string;
  readonly host: string;
}

/**
 * The four calls the library makes with everything we do not use switched off (docs/posthog/SPIKE.md): its events go to
 * /e/ until it has read the project's settings, then where they say, /i/v0/e/.
 */
export const USAGE_PATHS: readonly UsagePath[] = [
  { method: "get", path: "/array/{token}/config", host: POSTHOG_ASSETS },
  { method: "post", path: "/e/", host: POSTHOG_INGEST },
  { method: "post", path: "/i/v0/e/", host: POSTHOG_INGEST },
  { method: "post", path: "/s/", host: POSTHOG_INGEST },
];

/** Far past a recording's largest batch, which the library keeps under PostHog's own limit of about 1 MB. */
export const USAGE_MOST_BYTES = 1_048_576;

/**
 * The project's settings as the stand-in answers them: events and recordings sent where PostHog's own say, and nothing
 * else the library might start.
 */
export const USAGE_STUB_CONFIG = {
  analytics: { endpoint: "/i/v0/e/" },
  supportedCompression: ["gzip-js", "base64"],
  sessionRecording: { endpoint: "/s/" },
  autocapture_opt_out: false,
  capturePerformance: false,
  heatmaps: false,
} as const;
