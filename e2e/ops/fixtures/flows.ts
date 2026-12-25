// The flows of messages and calls the Flows page shows (docs/decisions/0436-flows-as-data.md). After the demo stands here
// with fewer steps than the one in force, and with a call, which none in force has: enough to show each kind of step,
// path and fall-off once. Its counts are made up.

import type { OpsReply } from "../answer.ts";
import { flowChanges } from "../../../src/policy/flow-diff.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";

type Flow = OpsReply<"/api/flows/{id}">["flow"];
type Definition = NonNullable<Flow["versions"][number]["definition"]>;

const DEFINITION: Definition = {
  starts: [{ event: "demo_done", often: "once_a_subject" }],
  only_for: [],
  leaves: [],
  falls: [{ id: "lost", happens: "demo_lost", next: "lost_wait" }],
  asides: [
    {
      id: "lost_path",
      name: "Lost",
      next: "lost_wait",
      falls: [{ id: "lost_path.right", happens: "demo_put_right", back: true }],
    },
  ],
  steps: [
    { id: "few_hours", kind: "wait", until: { after: "visit", by: { hours: 3 } }, next: "follow_up" },
    {
      id: "follow_up",
      kind: "message",
      template: "consultation_follow_up_v3",
      goes: "from_reminder_hour",
      late: { hours: 45 },
      next: "ring",
    },
    {
      id: "ring",
      kind: "call",
      call_kind: "demo_booking",
      script: { en: "Hello, this is Mane Man.\nHow did your demo go?", hi: "" },
      asks: [
        { key: "going_ahead", name: "Wants a fit", type: "yes_no" },
        { key: "when", name: "When to call", type: "one_of", options: ["Morning", "Evening"] },
      ],
      tries: 3,
      hours_apart: 2,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "two_days",
      next: "two_days",
    },
    { id: "two_days", kind: "wait", until: { after: "visit", by: { days: 2 } }, next: "going_ahead" },
    {
      id: "going_ahead",
      kind: "branch",
      paths: [
        {
          when: [{ fact: "own_patch" }],
          next: "may_follow",
          falls: [{ id: "going_ahead.unmarked", happens: "own_patch_unmarked", next: "week_none" }],
        },
      ],
      otherwise: "still_going_ahead",
      else_falls: [{ id: "going_ahead.marked", happens: "own_patch_marked", next: "week_own" }],
    },
    {
      id: "may_follow",
      kind: "branch",
      paths: [
        { when: [{ fact: "fit_booked" }], next: "week_booked" },
        { when: [{ fact: "questions_left" }], next: "week_own" },
      ],
      otherwise: "end",
    },
    { id: "week_booked", kind: "wait", until: { after: "visit", by: { days: 7 } }, next: "end" },
    { id: "week_own", kind: "wait", until: { after: "visit", by: { days: 7 } }, next: "end" },
    {
      id: "still_going_ahead",
      kind: "branch",
      paths: [
        { when: [{ not: "agreed_to_launches" }], next: "week_none" },
        { when: [{ fact: "on_order" }], next: "end" },
      ],
      otherwise: "last_nudge",
    },
    { id: "week_none", kind: "wait", until: { after: "visit", by: { days: 7 } }, next: "end" },
    {
      id: "last_nudge",
      kind: "message",
      template: "fit_last_nudge_v1",
      goes: "from_reminder_hour",
      late: "same_day",
      off: true,
      next: "end",
    },
    { id: "lost_wait", kind: "wait", until: { after: "visit", by: { days: 8 } }, next: "end" },
    { id: "end", kind: "end", outcome: "done" },
  ],
};

const VERSION = {
  version: 1,
  published_at: "2027-08-30T06:00:00.000Z",
  published_by: null,
  definition: DEFINITION,
  problems: [],
  swapped: [],
};

/** The kinds a call may be of: its own, and one that finds out nothing its branches ask. */
export const KINDS: Flow["call_kinds"] = [
  {
    ...{ id: "demo_booking", name: "Demo booking", waits: false },
    finds: [
      { key: "going_ahead", name: "Wants a fit", type: "yes_no" },
      { key: "when", name: "When to call", type: "one_of", options: ["Morning", "Evening"] },
    ],
    told: ["first_name", "language", "area", "area_served"],
  },
  {
    ...{ id: "service_due", name: "Service due", waits: false },
    finds: [{ key: "service", name: "Wants a service", type: "yes_no" }],
    told: ["first_name", "language"],
  },
];

export const AFTER_THE_DEMO: Flow = {
  id: "after",
  name: "After the demo",
  on: true,
  locked: false,
  problems: [],
  in_it: 6,
  nobody_yet: false,
  on_older: 0,
  calls_to_approve: [],
  call_kinds: KINDS,
  retired_kinds: [],
  mark: "mark-1",
  draft_state: null,
  step_locks: { going_ahead: "all" },
  made: false,
  version: 1,
  versions: [VERSION],
  links: [],
  campaign_links: [],
  reminder_hour: 18,
  promotion_hours: { opens: 540, closes: 1260, now: true },
  call_hours: { opens: 540, closes: 1260 },
  messages: [
    {
      template: "consultation_follow_up_v3",
      name: null,
      approved: true,
      consent: "whatsapp_visits",
      promotional: false,
      en: { body: "Hi Rohit, your demo is done.\nAny question, reply here.", buttons: ["Open the app"], stop: null },
      hi: { body: "नमस्ते Rohit, आपका डेमो हो गया।", buttons: ["ऐप खोलें"], stop: null },
      hi_approved: false,
      new_words: null,
    },
    {
      template: "fit_last_nudge_v1",
      name: null,
      approved: true,
      consent: "whatsapp_launches",
      promotional: true,
      en: { body: "Hi Rohit, still thinking it over?", buttons: ["Book"], stop: "Stop these messages" },
      hi: null,
      hi_approved: false,
      new_words: null,
    },
  ],
  waiting: { few_hours: 1, ring: 2, week_none: 3 },
  awaiting_yes: {},
};

type Words = OpsReply<"/api/message-words/{message}">["message"];
type Going = NonNullable<Words["going"]["en"]>;

/** A message's words as its drawer reads them, by the address asked: those going out in the flow above, and no new ones. */
export function wordsAsked(address: string): { message: Words } {
  const message = decodeURIComponent(new URL(address).pathname.split("/").at(-1) ?? "");
  const said = AFTER_THE_DEMO.messages.find(({ template }) => template === message);
  const inLanguage = (words: Flow["messages"][number]["en"] | undefined): Going | null =>
    words
      ? {
          text: words.body.replace("Rohit", "{{1}}"),
          buttons: [
            ...words.buttons.map((label) => ({ kind: "app" as const, label, locked: false })),
            ...(words.stop === null ? [] : [{ kind: "stop" as const, label: words.stop, locked: true }]),
          ],
        }
      : null;
  return {
    message: {
      message,
      locked: false,
      standing: null,
      going: { en: inLanguage(said?.en), hi: inLanguage(said?.hi), approved: null, revision: null },
      new: null,
      history: [],
      hindi_buttons: null,
      details: [{ number: 1, name: "first name", en: "Rohit", hi: "Rohit" }],
      revision: null,
      longest: { text: 550, label: 25 },
      submits: true,
    },
  };
}

type CallWords = OpsReply<"/api/flows/{id}/calls/{step}/words">;

/** The words of the flow's call as its drawer reads them: those it came with, which nobody approved, and no new ones. */
export function callAsked(): CallWords {
  const ring = DEFINITION.steps.find((step) => step.kind === "call");
  if (ring === undefined) throw new Error("the flow has no call");
  const { call_kind, script, asks, tries, hours_apart, longest } = ring;
  return {
    call: {
      locked: false,
      going: {
        words: { ...(call_kind && { call_kind }), script, asks, tries, hours_apart, longest },
        approved: null,
        revision: null,
      },
      new: null,
      standing: null,
      leaves: null,
      history: [],
      revision: null,
      longest: { script: 1200, name: 100 },
      calls_on: true,
    },
  };
}

/** The same flow with its version in force changed. */
export const withVersion = (changed: Partial<Flow["versions"][number]>): Flow => ({
  ...AFTER_THE_DEMO,
  versions: [{ ...VERSION, ...changed }],
});

/** The same flow as a setting can put it out of order: its second wait ends after those that follow it. */
export const SWAPPED = withVersion({
  definition: {
    ...DEFINITION,
    steps: DEFINITION.steps.map((step) =>
      step.id === "two_days" && step.kind === "wait" ? { ...step, until: { after: "visit", by: { days: 9 } } } : step,
    ),
  },
  problems: ["week_own comes before two_days, which it follows"],
  swapped: [{ step: "two_days", before: "week_own" }],
});

/** The same flow with a fall-off that ends it, as Visit day's does. */
export const ENDS = withVersion({
  definition: { ...DEFINITION, falls: [{ id: "lost", happens: "demo_lost", next: "end" }], asides: [] },
});

/** The same flow with a check on how its call ended, one person being called and two whose numbers wait for a yes. */
export const FOR_YES: Flow = {
  ...withVersion({
    definition: {
      ...DEFINITION,
      steps: [
        ...DEFINITION.steps.map((step) =>
          step.id === "ring" && step.kind === "call" ? { ...step, next: "ended", if_none: "ended" } : step,
        ),
        {
          id: "ended",
          kind: "branch",
          paths: [
            { when: [{ step: "ring", result: "done" }], next: "two_days" },
            { when: [{ step: "ring", result: "not_called" }], next: "end" },
          ],
          otherwise: "two_days",
        },
      ],
    },
  }),
  waiting: { few_hours: 1, ring: 3, week_none: 2 },
  awaiting_yes: { ring: 2 },
};

/** The same flow with the message of its folded path on, and waiting for WhatsApp. */
export const WITH_WHATSAPP: Flow = {
  ...withVersion({
    definition: {
      ...DEFINITION,
      steps: DEFINITION.steps.map((step) => {
        if (step.id !== "last_nudge" || step.kind !== "message") return step;
        const { off: _, ...on } = step;
        return on;
      }),
    },
  }),
  messages: AFTER_THE_DEMO.messages.map((said) =>
    said.template === "fit_last_nudge_v1" ? { ...said, approved: false } : said,
  ),
};

/** The same flow with nothing locked: the way to a locked step is locked with it, and this flow has one near its end. */
export const OPEN: Flow = { ...AFTER_THE_DEMO, step_locks: {} };

const DRAFT_DEFINITION: Definition = {
  ...DEFINITION,
  steps: DEFINITION.steps.map((step) =>
    step.id === "two_days" && step.kind === "wait" ? { ...step, until: { after: "visit", by: { days: 3 } } } : step,
  ),
};

type DraftState = NonNullable<Flow["draft_state"]>;

/** The open flow with a draft that makes its two-day wait three, and what is wrong with it. */
export const drafted = (faults: DraftState["faults"] = []): Flow => ({
  ...OPEN,
  mark: "mark-2",
  draft_state: {
    changes: flowChanges(FlowDefinition.parse(DEFINITION), FlowDefinition.parse(DRAFT_DEFINITION)),
    faults,
    edited_by: "neha@maneman.test",
    edited_at: "2027-08-31T06:00:00.000Z",
  },
  versions: [{ ...VERSION, version: 2, published_at: null, definition: DRAFT_DEFINITION }, VERSION],
});

type Listed = OpsReply<"/api/flows">["flows"][number];

const AFTER_LISTED: Listed = {
  id: "after",
  name: "After the demo",
  on: true,
  locked: false,
  problems: [],
  in_it: 6,
  starts: ["demo_done"],
  only_for: [],
  messages: ["consultation_follow_up_v3", "fit_last_nudge_v1"],
  calls: 1,
  awaiting: 0,
  new_words: null,
  version: 1,
  published_at: "2027-08-30T06:00:00.000Z",
  published_by: null,
  made: false,
  copyable: true,
  first_publish: null,
  draft: null,
  draft_changes: null,
};

export const FLOWS: OpsReply<"/api/flows"> = {
  flows: [
    AFTER_LISTED,
    {
      ...AFTER_LISTED,
      id: "code",
      name: "Sign-in code",
      locked: true,
      copyable: false,
      in_it: null,
      starts: ["code_asked"],
      messages: ["login_code_v1"],
      calls: 0,
    },
    {
      ...AFTER_LISTED,
      id: "recall",
      name: "Recall",
      on: false,
      copyable: false,
      in_it: 0,
      starts: ["batch_recalled"],
      messages: ["batch_recall_v1"],
      calls: 0,
      awaiting: 1,
    },
  ],
};
