// What the HR sync needs from the Worker's vars and secrets (docs/hr/frappe-hr-design.md): the Frappe HR site, the
// integration user's API key, and the secret Frappe signs its webhooks with. Staging and production share the one site,
// so staging must touch only the employees ticked Test employee, and production must pass over none.

import type { EnvironmentName } from "./environments.ts";
import type { Reader } from "./env-reader.ts";
import type { ProvidersRead } from "./settings-sections.ts";

export interface FrappeSettings {
  /** The site's origin, https. */
  readonly url: string;
  readonly apiKey: string;
  readonly apiSecret: string;
  /** Null until Frappe's webhooks are made: the webhook route then answers 404. */
  readonly webhookSecret: string | null;
  /** Staging's guard: every read applied and every write made is for a Test employee alone. */
  readonly testOnly: boolean;
}

/** Present when HR_PROVIDER is "frappe"; the stand-in and "none" hold nothing. */
export function readFrappe(
  read: Reader,
  providers: ProvidersRead,
  environment: EnvironmentName | undefined,
): FrappeSettings | null {
  if (providers.HR_PROVIDER !== "frappe") return null;
  const url = read.text("FRAPPE_URL").replace(/\/+$/, "");
  if (url !== "" && !url.startsWith("https://")) read.problems.push("FRAPPE_URL must be an https:// URL");
  const apiKey = read.text("FRAPPE_API_KEY");
  const apiSecret = read.text("FRAPPE_API_SECRET");
  const webhookSecret = read.optionalText("FRAPPE_WEBHOOK_SECRET");
  if (webhookSecret !== null && webhookSecret.length < 32) {
    read.problems.push("FRAPPE_WEBHOOK_SECRET must be at least 32 characters");
  }
  const testOnly = read.optionalFlag("FRAPPE_TEST_EMPLOYEES_ONLY");
  if (environment === "staging" && !testOnly) {
    read.problems.push("FRAPPE_TEST_EMPLOYEES_ONLY must be true in staging: it shares the company's real HR site");
  }
  if (environment === "production" && testOnly) {
    read.problems.push(
      "FRAPPE_TEST_EMPLOYEES_ONLY is set in production: the console would pass over every real employee",
    );
  }
  return { url, apiKey, apiSecret, webhookSecret, testOnly };
}
