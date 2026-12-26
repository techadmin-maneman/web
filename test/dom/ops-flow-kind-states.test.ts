// Every way the kind of a flow's call can stand, by everything that reads it: the call's card and drawer, publishing, the
// branch that asks what it found out, and the walk of somebody who said yes on it
// (docs/decisions/0461-what-a-call-is-told.md). All made up. An agent the provider refused is one that waits, where
// there is none before it, and else changes nothing here.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { callSaid } from "../../apps/ops/src/content/call-said.ts";
import { flowPage as copy } from "../../apps/ops/src/content/flows.ts";
import { kindNotes, lostNote, newAnswers } from "../../apps/ops/src/flows/call-kind.ts";
import { StepBadge } from "../../apps/ops/src/flows/FlowParts.tsx";
import { viewOf, type FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { PublishDrawer } from "../../apps/ops/src/flows/PublishDrawer.tsx";
import { checksOf } from "../../apps/ops/src/flows/publish-words.ts";
import { settingsPath } from "../../apps/ops/src/route.ts";
import type { Answers } from "../../src/policy/calls.ts";
import { publishFaults } from "../../src/policy/flow-checks.ts";
import { withKindsAnswers } from "../../src/policy/flow-kinds.ts";
import { walk } from "../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../src/policy/flows.ts";
import { CALL_KINDS } from "../node/apps/ops/flow-reads.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

type Kind = (typeof CALL_KINDS)[number];
const NOW = new Date("2026-10-05T06:00:00Z");
const [demo, service] = CALL_KINDS as unknown as readonly [Kind, Kind];
const READY = { ...service, waits: false };

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  // Whoever reads the page is still being asked for, and may open everything until then.
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", () => new Promise(() => undefined)),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface State {
  readonly kind?: string;
  /** The kinds there are now. */
  readonly kinds: readonly Kind[];
  /** How many of its kind's answers the step had as the flow was published. */
  readonly had?: number;
  /** The choice of what holds them back that the branch asks, in place of whether they want a demo. */
  readonly asks?: string;
}

const SAYS = { kind: "message", goes: "any_time", late: "any", next: "end" } as const;
const flowOf = ({ kind, had = 9, asks }: State) =>
  FlowDefinition.parse({
    ...{ starts: [{ event: "number_left", often: "once_a_person" }], only_for: [], leaves: [], falls: [] },
    steps: [
      {
        ...{ id: "ring", kind: "call", name: "First call", script: { en: "Hello", hi: "नमस्ते" }, call_kind: kind },
        ...{ asks: (kind === "service" ? service : demo).finds.slice(0, had), tries: 1, hours_apart: 1 },
        ...{ hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: "end", next: "asked" },
      },
      {
        ...{ id: "asked", kind: "branch", otherwise: "else" },
        paths: [
          {
            when: [{ step: "ring", ...(asks ? { answer: "holds", is: asks } : { answer: "wants_demo", is: true }) }],
            next: "yes",
          },
        ],
      },
      { id: "yes", template: "first_words_v1", ...SAYS },
      { id: "else", template: "other_words_v1", ...SAYS },
      { id: "end", kind: "end", outcome: "done" },
    ],
  });

/** Where the publish drawer leads from what it checked; null for nowhere. */
function wayFrom(draft: NonNullable<ReturnType<typeof viewOf>>, faults: ReturnType<typeof publishFaults>) {
  const state = { faults, changes: [], edited_by: null, edited_at: null };
  const still = { live: null, isMoved: false, busy: false, refusal: null };
  const props = { ...still, draft, state } as unknown as Parameters<typeof PublishDrawer>[0];
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);
  act(() => {
    root.render(createElement(PublishDrawer, props));
  });
  const way = document.querySelector("li a")?.getAttribute("href") ?? null;
  act(() => {
    root.unmount();
  });
  page.remove();
  return way;
}

/** What each reader makes of the flow with its call's kind standing so. */
function readings(state: State) {
  const { kind, kinds } = state;
  const now = new Map(kinds.map(({ id, finds }) => [id, finds]));
  const kept = flowOf(state);
  const version = { version: 1, definition: kept, published_at: NOW.toISOString(), published_by: null };
  const more = { links: [], messages: [], calls_to_approve: [], draft_state: null, swapped: [], problems: [] };
  const flow = {
    id: "made",
    version: 1,
    versions: [{ ...version, ...more }],
    call_kinds: kinds,
    retired_kinds: [],
    ...more,
  };
  const view = viewOf(flow as unknown as Parameters<typeof viewOf>[0], "live");
  if (view === null) throw new Error("the flow is not drawn");
  const badge = (id: string) => {
    const step = view.definition.steps.find((each) => each.id === id);
    const page = { flow: view } as unknown as FlowPage;
    const holder = document.createElement("div");
    holder.innerHTML = renderToStaticMarkup(createElement(StepBadge, { page, step: step as never }));
    return holder.textContent;
  };
  const drafted = withKindsAnswers(kept, now);
  const faults = publishFaults(drafted, {
    ...{ locks: {}, made: true, valueOf: () => null, approved: new Set(["first_words_v1", "other_words_v1"]) },
    ...{ launches: new Set<string>(), standings: new Map(), callsToApprove: new Set<string>(), callsOn: true },
    ...{ kinds: now, times: new Map(), was: null },
  });
  // The provider brings back what the kind asks, and a call of no kind what its step does.
  const asked =
    kinds.find(({ id }) => id === kind)?.finds ?? kept.steps.flatMap((s) => (s.kind === "call" ? s.asks : []));
  const given: Answers = asked.some(({ key }) => key === "wants_demo") ? { wants_demo: true } : {};
  const run = {
    ...{ event: "number_left" as const, moments: {}, since: null, facts: new Set<never>(), waiting: new Set<string>() },
    ...{ done: new Map([["ring", { result: "done", at: NOW }]]), answers: new Map([["ring", given]]) },
    ...{ sentAt: () => null, gone: () => false, enteredAt: NOW },
  } as const;
  const step = { id: "ring", longest: { days: 1 }, ...(kind !== undefined && { call_kind: kind }) } as const;
  return {
    card: badge("ring"),
    drawer: kindNotes(view, step, { call: null, mayChange: true }).map(({ words }) => words),
    isNew: [...newAnswers(view, "ring", kind)],
    publish: checksOf(view, faults).flatMap(({ isMet, words }) => (isMet ? [] : [words])),
    way: wayFrom(view, faults),
    branch: [badge("asked"), lostNote(view, "asked")],
    goes: walk(kept, run, { now: NOW, valueOf: () => null }).open.map((due) => due.step.id),
  };
}

const UNAPPROVED = callSaid.kind.unapproved;
/** What Demo booking finds out, with the choice "Family" taken from what holds them back. */
const fewer = demo.finds.map((ask) =>
  ask.type === "one_of" ? { ...ask, options: ask.options.filter((each) => each !== "Family") } : ask,
);
const WELL = { card: "", drawer: [], isNew: [], publish: [], way: null, branch: ["", null], goes: ["yes"] };
const NONE = {
  card: copy.noKind,
  drawer: ["Choose the kind of call. The flow can’t be published until then."],
  publish: ["“First call” has no kind of call. Choose one."],
};
const GONE = "Service due doesn’t find out “Wants a demo”.";

it.each<readonly [string, State, Partial<typeof WELL> | object]>([
  ["is there, its agent ready", { kind: "demo", kinds: [demo, READY] }, {}],
  ["was never chosen", { kinds: [demo, READY] }, NONE],
  ["is retired", { kind: "demo", kinds: [READY] }, NONE],
  [
    "was never chosen, its branch asking what its words from before do not find out",
    { kinds: [demo, READY], had: 0 },
    { ...NONE, branch: [copy.answerGone, ...NONE.drawer], goes: ["else"] },
  ],
  [
    "was never chosen, with none approved yet",
    { kinds: [] },
    {
      card: copy.noKindApproved,
      drawer: [`${UNAPPROVED}.`],
      publish: [`${UNAPPROVED}.`],
      way: settingsPath("kinds-of-call"),
    },
  ],
  [
    "offers no more the choice the branch asks",
    { kind: "demo", kinds: [{ ...demo, finds: fewer }, READY], asks: "Family" },
    {
      drawer: ["Demo booking has no choice “Family” in “What holds them back”. Change the branch that asks it."],
      publish: [
        "“First call” is Demo booking now, which has no choice “Family” in “What holds them back”. Change the branch, or the kind.",
      ],
      branch: [
        "Choice gone",
        "Demo booking has no choice “Family” in “What holds them back”. Change this branch, or the call’s kind.",
      ],
      goes: ["else"],
    },
  ],
  [
    "has no agent ready",
    { kind: "demo", kinds: [{ ...demo, waits: true }, READY] },
    { card: copy.gettingReady, drawer: ["Demo booking is getting ready. Calls wait for it, up to a day."] },
  ],
  ["asks more than when the flow was published", { kind: "demo", kinds: [demo], had: 1 }, { isNew: ["day", "holds"] }],
  [
    "does not ask what the branch does",
    { kind: "service", kinds: [demo, READY] },
    {
      drawer: [`${GONE} Change the branch that asks it.`],
      publish: [
        "“First call” is Service due now, which doesn’t find out “Wants a demo”. Change the branch, or the kind.",
      ],
      branch: [copy.answerGone, `${GONE} Change this branch, or the call’s kind.`],
      goes: ["else"],
    },
  ],
])("a call whose kind %s", (_, state, told) => {
  expect(readings(state)).toEqual({ ...WELL, ...told });
});
