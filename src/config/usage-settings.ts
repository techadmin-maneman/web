// What the Worker needs of PostHog (docs/posthog/DESIGN.md): the project's token, public, which the site and the app
// send with too, to capture the milestones under; and the narrow personal key its API takes, which forgetting a person
// needs. The key is a secret, POSTHOG_API_KEY, and never the all-scope key the setup script uses.

import { USAGE_PROJECTS } from "@maneman/web-kit/usage-ids";
import type { EnvironmentName } from "./environments.ts";
import { POSTHOG_PROJECT_ID } from "./usage.ts";

export interface UsageSettings {
  /** The project's token; null where nothing is sent to PostHog. */
  readonly token: string | null;
  readonly projectId: number;
  /** The personal key for PostHog's API; null until it is set, and forgetting waits for it. */
  readonly apiKey: string | null;
}

/** The token an environment with no project of its own is given, which PostHog never hears. */
const NOT_SENT = USAGE_PROJECTS.local.token;

export function readUsageSettings(
  read: { optionalText(name: string): string | null },
  providers: { readonly POSTHOG_PROVIDER?: string | undefined },
  environment: EnvironmentName | undefined,
): UsageSettings {
  // An environment the guard does not know is refused before anything is sent.
  const token = environment === undefined ? NOT_SENT : USAGE_PROJECTS[environment].token;
  return {
    token: token === NOT_SENT ? null : token,
    projectId: POSTHOG_PROJECT_ID,
    apiKey: providers.POSTHOG_PROVIDER === "posthog" ? read.optionalText("POSTHOG_API_KEY") : null,
  };
}
