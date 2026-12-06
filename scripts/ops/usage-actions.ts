// node --env-file=.env.posthog scripts/ops/usage-actions.ts [--apply]
//
// Writes the named actions Care and Growth pick from (src/config/usage-actions.ts) into PostHog's project, and the
// project's own capture settings: each action is created, or changed where its steps differ, by its plain name; none is
// deleted, so one taken off the list is deleted in PostHog by hand. Without --apply it prints what it would do and
// writes nothing. POSTHOG_API_KEY is the setup key in the git-ignored .env.posthog (docs/posthog/DESIGN.md), never the
// Worker's; it is never printed.

import { parseArgs } from "node:util";
import { POSTHOG_API, POSTHOG_PROJECT_ID } from "../../src/config/usage.ts";
import {
  USAGE_ACTIONS,
  USAGE_PROJECT_SETTINGS,
  usageActionSteps,
  type UsageAction,
  type UsageActionStep,
} from "../../src/config/usage-actions.ts";

const { values } = parseArgs({ options: { apply: { type: "boolean", default: false } } });

// Read as a script is run, where any may be missing, whatever the Worker's types say.
const given: Record<string, string | undefined> = process.env;
const key = given.POSTHOG_API_KEY ?? "";
if (key === "") {
  console.error("POSTHOG_API_KEY is not set: run with --env-file=.env.posthog");
  process.exit(1);
}

const PROJECT = `${POSTHOG_API}/api/projects/${String(POSTHOG_PROJECT_ID)}`;

/** Said on each action in PostHog, so nobody edits it there. */
const DESCRIPTION = "Named in the repository (src/config/usage-actions.ts): change it there, not here.";

async function call<T>(method: "GET" | "POST" | "PATCH", url: string, body?: unknown): Promise<T> {
  // The setup key goes to PostHog's own host alone, whatever host a list's next page names.
  const host = new URL(url).origin;
  if (host !== new URL(POSTHOG_API).origin) throw new Error(`${method} refused: ${host} is not PostHog's API host`);
  const answer = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!answer.ok)
    throw new Error(`${method} ${new URL(url).pathname}: ${String(answer.status)} ${await answer.text()}`);
  return await answer.json();
}

interface HeldStep {
  readonly event: string | null;
  readonly url: string | null;
  readonly url_matching: string | null;
  readonly properties: readonly { key: string; value: unknown; operator?: string; type: string }[] | null;
}

interface HeldAction {
  readonly id: number;
  readonly name: string;
  readonly description: string;
  readonly steps: readonly HeldStep[];
}

async function heldActions(): Promise<HeldAction[]> {
  const held: HeldAction[] = [];
  let next: string | null = `${PROJECT}/actions/?limit=200`;
  while (next !== null) {
    // A list that fits one page names no next one.
    const page: { results: HeldAction[]; next?: string | null } = await call("GET", next);
    held.push(...page.results);
    next = page.next ?? null;
  }
  return held;
}

/** A step as PostHog holds it, cut to what we set, so the two compare. */
function asWritten(step: HeldStep): UsageActionStep {
  const properties = (step.properties ?? []).map(({ key: name, value, operator, type }) => ({
    key: name,
    value: value as string | boolean,
    operator: (operator ?? "exact") as "exact",
    type: type as "event",
  }));
  return {
    event: step.event ?? "",
    ...(step.url === null ? {} : { url: step.url, url_matching: "regex" as const }),
    ...(properties.length === 0 ? {} : { properties }),
  };
}

const same = (held: HeldAction, steps: readonly UsageActionStep[]) =>
  held.description === DESCRIPTION && JSON.stringify(held.steps.map(asWritten)) === JSON.stringify(steps);

async function writeAction(action: UsageAction, held: HeldAction | undefined): Promise<string> {
  const steps = usageActionSteps(action);
  if (held !== undefined && same(held, steps)) return `same    ${action.name}`;
  const body = { name: action.name, description: DESCRIPTION, steps };
  if (values.apply) {
    await (held === undefined
      ? call("POST", `${PROJECT}/actions/`, body)
      : call("PATCH", `${PROJECT}/actions/${String(held.id)}/`, body));
  }
  return `${held === undefined ? "create" : "update"}  ${action.name}`;
}

async function writeSettings(): Promise<string[]> {
  const project: Record<string, unknown> & { organization: string } = await call("GET", `${PROJECT}/`);
  const changed = Object.entries(USAGE_PROJECT_SETTINGS).filter(
    ([field, value]) => JSON.stringify(project[field]) !== JSON.stringify(value),
  );
  if (values.apply && changed.length > 0) {
    await call(
      "PATCH",
      `${POSTHOG_API}/api/organizations/${project.organization}/projects/${String(POSTHOG_PROJECT_ID)}/`,
      Object.fromEntries(changed),
    );
  }
  return changed.map(
    ([field, value]) => `set     ${field}: ${JSON.stringify(project[field])} -> ${JSON.stringify(value)}`,
  );
}

const held = await heldActions();
const lines = [];
for (const action of USAGE_ACTIONS) {
  const named = held.filter(({ name }) => name === action.name);
  if (named.length > 1)
    console.warn(`${action.name}: ${String(named.length)} actions hold this name; the first is used`);
  lines.push(await writeAction(action, named[0]));
}
lines.push(...(await writeSettings()));
const unlisted = held.filter(({ name }) => !USAGE_ACTIONS.some((action) => action.name === name));
lines.push(...unlisted.map(({ name }) => `left    ${name} (not on the list; delete it in PostHog if it is ours)`));
console.log(lines.join("\n"));
console.log(values.apply ? "\nWritten." : "\nNothing written: run again with --apply to write it.");
