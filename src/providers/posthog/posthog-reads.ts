// Reading PostHog under the Worker's own key (docs/posthog/SPIKE.md, "PR 2"): the cohorts Growth marked for the
// console, a cohort's keys and a key's newest actions. A key goes to PostHog's query as a bound value, never into its
// text; a cohort's number, checked whole, is the only thing of ours written there.

import { POSTHOG_API } from "../../config/usage.ts";
import type { UsageSettings } from "../../config/usage-settings.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { UsageAction, UsageCohort, UsagePlatform, UsageRead } from "./index.ts";

const TIMEOUT_MS = 10_000;
const CONSOLE_MARK = "[console]";
/** More than all our clients; a cohort past it is read in part, and the log says so. */
const MOST_KEYS = 10_000;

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
): Pick<UsagePlatform, "consoleCohorts" | "cohortKeys" | "recentActions"> {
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
    async consoleCohorts() {
      const answer = await read<{ readonly results: readonly ApiCohort[] }>("cohorts", `${project}/cohorts/?limit=100`);
      if (answer.kind !== "read") return failed(answer);
      const marked = answer.value.results.filter(
        (cohort) => !cohort.deleted && (cohort.description ?? "").includes(CONSOLE_MARK),
      );
      return { kind: "read", value: marked.map(cohortOf) };
    },

    async cohortKeys(id) {
      if (!Number.isSafeInteger(id)) throw new Error("a cohort's number is a whole number");
      const answer = await query(
        "cohort_keys",
        `SELECT distinct_id FROM person_distinct_ids WHERE person_id IN COHORT ${String(id)} LIMIT ${String(MOST_KEYS)}`,
      );
      if (answer.kind === "refused" && answer.status === 400 && isMissingCohort(answer.body)) return { kind: "gone" };
      if (answer.kind !== "read") return failed(answer);
      const keys = answer.value.results.map((row) => String(row[0]));
      if (keys.length === MOST_KEYS) deps.log.warn("usage_cohort_truncated", { cohort: id, keys: keys.length });
      return { kind: "read", value: keys };
    },

    async recentActions(key) {
      const answer = await query(
        "recent_actions",
        "SELECT event, timestamp, properties.$session_id FROM events WHERE distinct_id = {key} " +
          "ORDER BY timestamp DESC LIMIT 10",
        { key },
      );
      if (answer.kind !== "read") return failed(answer);
      return { kind: "read", value: answer.value.results.map(actionOf) };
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

function actionOf(row: readonly unknown[]): UsageAction {
  const [event, at, sessionId] = row;
  return { event: String(event), at: String(at), sessionId: typeof sessionId === "string" ? sessionId : null };
}
