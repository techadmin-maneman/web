// Reading PostHog under the Worker's own key (docs/posthog/SPIKE.md, "PR 2"): the cohorts Growth marked for the
// console, a cohort's keys of ours and a person's newest pages and events. A key goes to a query as a bound value, never
// into its text; a cohort's number, checked whole, is the only thing of ours written there.

import { POSTHOG_API } from "../../config/usage.ts";
import type { UsageSettings } from "../../config/usage-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { UsageCohort, UsagePlatform, UsageRead, UsageRecent } from "./index.ts";

const TIMEOUT_MS = 10_000;
const CONSOLE_MARK = "[console]";
/** As many cohorts as PostHog lists on a page. */
const PAGE = 100;
/** Enough of a client's newest pages and events to find their ten newest named actions in. */
const RECENT = 50;
/** More of our keys than we have clients; a cohort past it is read in part, and the log says so. */
const MOST_KEYS = 10_000;
/** Our keys' shape (src/domain/analytics/usage-key.ts): an ID PostHog made for a visitor is never one. */
const OUR_KEY = "^[0-9a-f]{32}$";

interface ApiCohort {
  readonly id: number;
  readonly name: string;
  readonly description: string | null;
  readonly deleted: boolean;
  readonly count: number | null;
  readonly is_calculating: boolean;
  readonly last_calculation: string | null;
}

interface ApiQuery {
  readonly results: readonly (readonly unknown[])[];
}

interface ApiError {
  readonly code?: unknown;
  readonly detail?: unknown;
}

type Answer<T> = UsageRead<T> | { readonly kind: "refused"; readonly status: number; readonly body: ApiError | null };

export function createPostHogReads(
  settings: UsageSettings,
  deps: VendorFetchDependencies,
): Pick<UsagePlatform, "pages" | "consoleCohorts" | "cohortKeys" | "recentEvents"> {
  const project = `${POSTHOG_API}/api/projects/${String(settings.projectId)}`;

  async function read<T>(step: string, url: string, body?: unknown): Promise<Answer<T>> {
    if (settings.apiKey === null) return { kind: "held", error: "no_api_key" };
    const headers: Record<string, string> = { Authorization: `Bearer ${settings.apiKey}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const answer = await vendorFetch(
      deps,
      { vendor: "posthog", step, timeoutMs: TIMEOUT_MS, codeOf: (refusal) => codeOf(refusal as ApiError | null) },
      url,
      body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) },
    );
    if (answer instanceof VendorUnreachable) return { kind: "failed", error: answer.message };
    if (answer.ok) return { kind: "read", value: (await answer.json()) as T };
    const refusal = (await answer.json().catch(() => null)) as ApiError | null;
    const code = codeOf(refusal);
    const error = code === null ? String(answer.status) : `${String(answer.status)} ${code}`;
    // A key refused, or one without the scope to read, waits until someone puts it right.
    if (answer.status === 401 || answer.status === 403) return { kind: "held", error };
    return { kind: "refused", status: answer.status, body: refusal };
  }

  const query = (step: string, text: string, values?: Record<string, string>) =>
    read<ApiQuery>(step, `${project}/query/`, {
      query: values === undefined ? { kind: "HogQLQuery", query: text } : { kind: "HogQLQuery", query: text, values },
    });

  return {
    pages: `${POSTHOG_API}/project/${String(settings.projectId)}`,

    async consoleCohorts(from) {
      const answer = await read<{
        readonly count?: number;
        readonly next?: string | null;
        readonly results: readonly ApiCohort[];
      }>("cohorts", `${project}/cohorts/?limit=${String(PAGE)}&offset=${String(from)}`);
      if (answer.kind !== "read") return failed(answer);
      const { results } = answer.value;
      const marked = results.filter((cohort) => !cohort.deleted && (cohort.description ?? "").includes(CONSOLE_MARK));
      const more = (answer.value.next ?? null) !== null && results.length > 0;
      const next = more ? from + results.length : null;
      return { kind: "read", value: { cohorts: marked.map(cohortOf), next, count: answer.value.count ?? null } };
    },

    async cohortKeys(id) {
      if (!Number.isSafeInteger(id)) throw new Error("a cohort's number is a whole number");
      // One past the most, to tell a cohort of exactly that many from a larger one.
      const answer = await query(
        "cohort_keys",
        `SELECT distinct_id FROM person_distinct_ids WHERE person_id IN COHORT ${String(id)} ` +
          `AND match(distinct_id, '${OUR_KEY}') ORDER BY distinct_id LIMIT ${String(MOST_KEYS + 1)}`,
      );
      if (answer.kind === "refused" && answer.status === 400 && isMissingCohort(answer.body)) return { kind: "gone" };
      if (answer.kind !== "read") return failed(answer);
      const keys = answer.value.results.slice(0, MOST_KEYS).map((row) => String(row[0]));
      const whole = answer.value.results.length <= MOST_KEYS;
      if (!whole) deps.log.warn("usage_cohort_truncated", { cohort: id, keys: keys.length });
      return { kind: "read", value: { keys, whole } };
    },

    async recentEvents(key) {
      // The person's, so pages opened before PostHog was told the key count too. Pages opened and our own events;
      // PostHog's own, as clicks, autocapture and the like, are left in PostHog.
      const answer = await query(
        "recent_events",
        "SELECT event, timestamp, properties.$session_id, properties.$current_url, properties FROM events " +
          "WHERE person_id IN (SELECT person_id FROM person_distinct_ids WHERE distinct_id = {key}) " +
          `AND (event = '$pageview' OR NOT startsWith(event, '$')) ORDER BY timestamp DESC LIMIT ${String(RECENT)}`,
        { key },
      );
      if (answer.kind !== "read") return failed(answer);
      return { kind: "read", value: answer.value.results.map(recentOf) };
    },
  };
}

function codeOf(body: ApiError | null): string | null {
  return typeof body?.code === "string" ? body.code : null;
}

function isMissingCohort(body: ApiError | null): boolean {
  const detail = body?.detail;
  return (
    codeOf(body) === "hogql_query_error" && typeof detail === "string" && detail.startsWith("Could not find cohort")
  );
}

/** A refusal as a send's outcome: tried again later. */
function failed(answer: Exclude<Answer<unknown>, { kind: "read" }>): Exclude<UsageRead<never>, { kind: "read" }> {
  if (answer.kind !== "refused") return answer;
  const code = codeOf(answer.body);
  return { kind: "failed", error: code === null ? String(answer.status) : `${String(answer.status)} ${code}` };
}

function cohortOf(cohort: ApiCohort): UsageCohort {
  return {
    id: cohort.id,
    name: cohort.name,
    count: cohort.count ?? 0,
    calculatedAt: cohort.last_calculation,
    calculating: cohort.is_calculating,
  };
}

function recentOf(row: readonly unknown[]): UsageRecent {
  const [event, at, sessionId, url, properties] = row;
  return {
    event: String(event),
    at: String(at),
    sessionId: typeof sessionId === "string" ? sessionId : null,
    url: typeof url === "string" ? url : null,
    properties: propertiesOf(properties),
  };
}

/** An event's properties, which PostHog answers as JSON text; none where they do not read as an object. */
function propertiesOf(text: unknown): Readonly<Record<string, unknown>> {
  if (typeof text !== "string") return {};
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
