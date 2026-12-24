// The flows the migrations bring, in the versions in force (migrations/0314_flows.sql, 0317_flow_places.sql), against the code that sends today: each kind of message
// has one owning flow or is left out by name, and each wait is the code's own or a link to its setting.

import { describe, expect, it } from "vitest";
import { settings } from "../../../apps/ops/src/content/settings.ts";
import { NEXT_VERSION } from "../../../src/config/approved-templates.ts";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import { TEMPLATES, type TemplateName } from "../../../src/config/message-templates.ts";
import { CONSULTATION_SOON_MINUTES } from "../../../src/domain/messages/visit-messages.ts";
import { STILL_HELPS_MINUTES } from "../../../src/domain/messages/technician-updates.ts";
import { isTransactional } from "../../../src/policy/consents.ts";
import { hasCome } from "../../../src/policy/flow-changes.ts";
import { linksOf, swappedWaits } from "../../../src/policy/flow-lengths.ts";
import { SET_IN_FLOWS } from "../../../src/policy/flow-settings.ts";
import type { FlowFact } from "../../../src/policy/flow-walk.ts";
import {
  FLOW_EVENTS,
  FLOW_FACTS,
  FlowDefinition,
  publishProblems,
  StepLocks,
  type FlowStep,
} from "../../../src/policy/flows.ts";
import { FOLLOW_UP_WITHIN_HOURS, REVIEW_REQUEST_DAY } from "../../../src/policy/follow-ups.ts";
import { isChoice, settingNamed } from "../../../src/policy/ops-settings.ts";
import { databaseThrough } from "../database/migrations.ts";

const db = databaseThrough();
const FLOWS = db
  .prepare(
    `SELECT f.id, f.is_on, f.locked, f.step_locks, MAX(v.version), v.definition, v.live_at, v.published_by
     FROM flows f JOIN flow_versions v ON v.flow_id = f.id WHERE v.live_at IS NOT NULL GROUP BY f.id ORDER BY f.position`,
  )
  .all()
  .map((row) => ({
    id: String(row.id),
    on: row.is_on === 1,
    locked: row.locked === 1,
    published: row.live_at !== null && row.published_by === null,
    locks: StepLocks.parse(JSON.parse(String(row.step_locks))),
    definition: FlowDefinition.parse(JSON.parse(String(row.definition))),
  }));

/** The templates each kind of message may go as, and the flow that owns it; null for a kind no flow sends. */
const KINDS: Readonly<Record<MessageKind, readonly [flow: string | null, ...templates: TemplateName[]]>> = {
  tryon_result: ["tryon", "tryon_result_v1"],
  consultation_confirmation: ["booking", "consultation_booked_v1", "one_visit_booked_v3", "one_visit_booked_v4"],
  visit_reminder: ["day", "visit_reminder_v1", "visit_reminder_questions_v1", "own_patch_reminder_v1"],
  waitlist_confirmation: ["waitlist", "waitlist_listed_v1", "waitlist_listed_alert_v1"],
  payment_receipt: [
    "payments",
    "visit_booked_v1",
    "own_patch_booked_v1",
    "visit_booked_credit_v1",
    "visit_booked_code_v1",
    "visit_booked_at_visit_v1",
  ],
  nothing_to_pay: ["payments", "visit_fitted_code_v4"],
  link_paid: ["payments", "link_paid_v1"],
  fit_refunded: ["payments", "fit_refunded_v1"],
  upi_received: ["payments", "upi_received_v1"],
  custom_order_paid: ["payments", "custom_order_paid_v1"],
  custom_order_refunded: ["payments", "custom_order_refunded_v1"],
  payment_link: ["payments", "payment_link_v1"],
  advance_link: ["payments", "advance_link_v1"],
  reschedule_confirmation: ["moves", "visit_moved_v1"],
  visit_moved: ["moves", "visit_moved_v1"],
  cancel_confirmation: [
    "moves",
    "visit_missed_by_us_v1",
    "visit_cancelled_v2",
    "visit_cancelled_credit_v1",
    "visit_cancelled_credit_lost_v2",
    "visit_cancelled_credit_gone_v1",
    "visit_cancelled_refund_v1",
  ],
  visit_cancelled: ["moves", "visit_cancelled_v2"],
  move_proposed: ["moves", "move_proposed_v1"],
  arrival_notice: ["day", "technician_arrived_v1"],
  technician_update: ["day", "technician_on_the_way_v1", "technician_at_gate_v1", "technician_running_late_v1"],
  no_show_decided: [
    "moves",
    "no_show_missed_v2",
    "no_show_charged_paid_v1",
    "no_show_charged_fee_v1",
    "no_show_charged_credit_v1",
    "no_show_waived_v2",
    "no_show_waived_paid_v1",
    "no_show_waived_refund_v1",
    "no_show_waived_credit_v2",
    "no_show_waived_credit_back_v1",
    "no_show_waived_credit_gone_v1",
  ],
  no_show_dispute_ruled: [
    "moves",
    "no_show_dispute_upheld_v1",
    "no_show_dispute_refunded_v1",
    "no_show_dispute_credit_back_v1",
    "no_show_dispute_credit_gone_v1",
  ],
  booking_refunded: [
    "moves",
    "booking_refunded_v3",
    "booking_not_made_v3",
    "booking_not_made_credit_v3",
    "move_refunded_v1",
    "move_not_made_v1",
  ],
  next_service_reminder: ["next", "next_visit_due_v1", "next_visit_overdue_v1"],
  friend_fitted: [
    "referrals",
    "friend_fitted_v2",
    "friend_fitted_each_v1",
    "friend_fitted_yours_v1",
    "friend_fitted_thanks_v1",
  ],
  friend_credited: ["referrals", "friend_credited_v2"],
  referral_rejected: ["referrals", "referral_rejected_referrer_v1", "referral_rejected_friend_v1"],
  credits_expiring: ["credits", "credits_expiring_v2"],
  launch_alert: ["waitlist", "launch_alert_v1"],
  consultation_exists: ["site", "consultation_exists_v2"],
  book_in_app: ["site", "book_in_app_v4"],
  address_on_account: ["site", "address_on_account_v1"],
  address_not_served: ["site", "address_not_served_v3"],
  deletion_rejected: ["account", "deletion_rejected_v1"],
  concern_received: ["account", "concern_received_v1"],
  concern_answered: ["account", "concern_answered_v1"],
  recall_notice: ["recall", "recall_notice_v2"],
  consultation_follow_up: ["after", "consultation_follow_up_v3"],
  fit_aftercare: ["fit", "fit_aftercare_v4"],
  first_check_in: ["fit", "first_check_in_v1"],
  second_check_in: ["fit", "second_check_in_v3"],
  messages_stopped: [null, "messages_stopped_v1"], // the answer to STOP
  consultation_soon: ["day", "consultation_soon_v1"],
  hair_questions: [null, "hair_questions_v1"], // written only while the reminder that asks them awaits approval
  fit_nudge: ["after", "fit_nudge_v1"],
  fit_last_nudge: ["after", "fit_last_nudge_v1"],
  review_request: ["fit", "review_request_v1"],
  referral_nudge: ["service", "referral_nudge_v1"],
  own_patch_welcome: ["own", "own_patch_welcome_v1"],
  own_patch_nudge: ["own", "own_patch_nudge_v1"],
  own_patch_care: ["own", "own_patch_care_v1"],
  cohort_message: [null, "cohort_consultation_v1", "cohort_app_v1"], // Growth choose who and when
  flow_message: [null], // ops write it, and no flow the code begins with holds one
};
/** Sent apart from the queue of messages, by the flow that owns each. */
const NO_KIND: Readonly<Partial<Record<TemplateName, string>>> = { login_code_v1: "code", deletion_done_v1: "account" };
/** The after-hours reply, and the lines a text ends with. */
const NO_FLOW: readonly TemplateName[] = ["care_after_hours_v1", "stop_link_v1", "app_link_v1"];

const messagesOf = (steps: readonly FlowStep[]) => steps.filter((step) => step.kind === "message");
const ownersOf = (template: string) =>
  FLOWS.filter(({ definition }) => messagesOf(definition.steps).some((step) => step.template === template)).map(
    ({ id }) => id,
  );
function step(flow: string, id: string): FlowStep {
  const found = FLOWS.find((each) => each.id === flow)?.definition.steps.find((each) => each.id === id);
  if (found === undefined) throw new Error(`${flow} has no step ${id}`);
  return found;
}

/** Every step a step names as one that may follow it. */
function followsOf({ steps }: FlowDefinition, from: FlowStep): FlowStep[] {
  const names = new Set(
    [...JSON.stringify(from).matchAll(/"(?:next|otherwise|if_none|if_past)":"([^"]+)"/g)].map(([, id]) => id),
  );
  return steps.filter(({ id }) => names.has(id));
}
/** The steps a run comes to from these, going on from each that `through` lets it pass. */
function reached(flow: FlowDefinition, from: readonly FlowStep[], through: (step: FlowStep) => boolean): Set<FlowStep> {
  const found = new Set<FlowStep>();
  const left = [...from];
  for (let step = left.pop(); step !== undefined; step = left.pop()) {
    if (found.has(step)) continue;
    found.add(step);
    if (through(step)) left.push(...followsOf(flow, step));
  }
  return found;
}

interface Run {
  /** What started it; its first start without one. */
  readonly event?: string;
  readonly facts?: readonly string[];
  /** What is true as one step is reached, in place of `facts`. */
  readonly at?: Readonly<Record<string, readonly string[]>>;
  /** Messages that went lately, in an earlier run about the same subject. */
  readonly lately?: readonly string[];
  /** Waits whose time had come before the visit was booked, or the credits given. */
  readonly past?: readonly string[];
}

/** The templates a run sends, and how it ends, with every wait over. */
function walk(id: string, { event, facts = [], at = {}, lately = [], past = [] }: Run): string[] {
  const flow = FLOWS.find((each) => each.id === id)?.definition;
  if (flow === undefined) throw new Error(`no flow ${id}`);
  const went = new Set(lately);
  const said: string[] = [];
  let came: string | undefined = event ?? flow.starts[0]?.event;
  type Condition = Extract<FlowStep, { kind: "branch" }>["paths"][number]["when"][number];
  const isMet = (condition: Condition, now: readonly string[]): boolean => {
    if ("fact" in condition) return now.includes(condition.fact);
    if ("not" in condition) return !now.includes(condition.not);
    if ("event" in condition) return condition.event === came;
    if ("sent" in condition) return condition.sent.some((each) => went.has(each));
    if ("result" in condition) return went.has(condition.step) === (condition.result === "sent");
    return "within" in condition;
  };
  let here = flow.steps[0];
  while (here !== undefined && here.kind !== "end") {
    const current: FlowStep = here;
    const now = at[current.id] ?? facts;
    const given = new Set(now as readonly FlowFact[]);
    const fall = (flow.falls ?? []).find((each) => hasCome(each.happens, { facts: given, done: new Map() }));
    if (fall !== undefined && "next" in fall && fall.next !== current.id) {
      here = flow.steps.find((each) => each.id === fall.next);
      continue;
    }
    let next = "next" in current ? current.next : "";
    if (current.kind === "message" && !(current.unless ?? []).some((each) => isMet(each, now))) {
      went.add(current.id);
      said.push(current.template);
    } else if (current.kind === "branch") {
      next = current.paths.find(({ when }) => when.some((each) => isMet(each, now)))?.next ?? current.otherwise;
    } else if (current.kind === "wait") {
      if ("events" in current.until) came = current.until.events[0];
      else if (past.includes(current.id)) next = current.until.if_past ?? next;
    }
    here = flow.steps.find((each) => each.id === next);
  }
  return here?.kind === "end" && here.outcome === "care_task" ? [...said, "care task"] : said;
}

const DEMO_FOLLOW_UPS = ["consultation_follow_up_v3", "fit_nudge_v1", "fit_last_nudge_v1"];
const REMINDERS = ["visit_reminder_v1", "consultation_soon_v1"];

describe("a run of a flow sends what the code does", () => {
  it.each<readonly [string, string, Run, readonly string[]]>([
    ["a demo with nothing after it", "after", { facts: ["agreed_to_launches"] }, DEMO_FOLLOW_UPS],
    ["a demo they did not go ahead from", "after", { facts: ["agreed_to_launches", "demo_lost"] }, []],
    [
      "a fit booked within hours and called off",
      "after",
      { facts: ["agreed_to_launches", "fit_was_booked"] },
      DEMO_FOLLOW_UPS.slice(1),
    ],
    [
      "a fit that stood on day 2 and was called off by day 7",
      "after",
      {
        facts: ["agreed_to_launches"],
        at: { going_ahead: ["agreed_to_launches", "fit_booked", "fit_was_booked"] },
      },
      ["consultation_follow_up_v3", "fit_last_nudge_v1"],
    ],
    [
      "launches agreed to only after day 2",
      "after",
      { at: { still_going_ahead: ["agreed_to_launches"] } },
      ["consultation_follow_up_v3", "fit_last_nudge_v1"],
    ],
    [
      "a patch on order after the demo",
      "after",
      { facts: ["agreed_to_launches", "on_order"] },
      DEMO_FOLLOW_UPS.slice(0, 1),
    ],
    [
      "credits that were used, then given back",
      "credits",
      { at: { any_first: ["credits_used"] } },
      ["credits_expiring_v2"],
    ],
    ["credits that are used", "credits", { facts: ["credits_used"] }, []],
    ["a service booked, then called off", "next", { at: { booked_yet: ["booked_since"] } }, ["care task"]],
    [
      "a service booked in answer to its reminder",
      "next",
      { at: { still_due: ["booked_since"] } },
      ["next_visit_due_v1"],
    ],
    ["a place joined without asking to be told", "waitlist", {}, ["waitlist_listed_v1"]],
    [
      "a place joined asking to be told",
      "waitlist",
      { facts: ["asked_to_be_told", "agreed_to_launches"] },
      ["waitlist_listed_alert_v1"],
    ],
    [
      "a place opened for one who asked, whenever they did",
      "waitlist",
      { event: "area_opened", facts: ["asked_to_be_told", "agreed_to_launches"] },
      ["launch_alert_v1"],
    ],
    ["a place opened for one who did not ask", "waitlist", { event: "area_opened", facts: ["agreed_to_launches"] }, []],
    ["a place opened for one no longer agreed", "waitlist", { event: "area_opened", facts: ["asked_to_be_told"] }, []],
    [
      "a city opened for one who gave it alone",
      "waitlist",
      { event: "area_opened", facts: ["city_alone", "lets_us_tell_of_launches"] },
      ["launch_alert_v1"],
    ],
    ["a city opened for one who may not be told", "waitlist", { event: "area_opened", facts: ["city_alone"] }, []],
    [
      "a place opened for one told of it already",
      "waitlist",
      { event: "area_opened", facts: ["told_of_opening", "asked_to_be_told", "agreed_to_launches"] },
      [],
    ],
    ["a demo", "day", { facts: ["demo"] }, REMINDERS],
    [
      "a demo booked under two hours away",
      "day",
      { facts: ["demo"], past: ["two_hours_before"] },
      REMINDERS.slice(0, 1),
    ],
    [
      "a demo moved within the day, some hours on",
      "day",
      { event: "visit_moved", facts: ["demo"], lately: ["reminder"] },
      REMINDERS.slice(1),
    ],
    [
      "a demo moved a little after its reminder, told again once four hours are over",
      "day",
      { event: "visit_moved", facts: ["demo"], lately: ["reminder", "soon"] },
      REMINDERS.slice(1),
    ],
    [
      "a reminder that went in another text today",
      "day",
      { event: "visit_moved", facts: ["own_patch_service"], lately: ["reminder"] },
      [],
    ],
    ["a visit we missed", "moves", { event: "visit_cancelled", facts: ["missed_by_us"] }, ["visit_missed_by_us_v1"]],
    [
      "a visit we missed, its money returned",
      "moves",
      { event: "visit_cancelled", facts: ["missed_by_us", "refunded"] },
      ["visit_cancelled_refund_v1"],
    ],
    [
      "a held referral refused, to a side with a reward",
      "referrals",
      { facts: ["referral_held", "referral_refused", "referrer"] },
      ["referral_rejected_referrer_v1"],
    ],
    [
      "a held referral refused, to a side with none",
      "referrals",
      { facts: ["referral_held", "referral_refused", "referrer", "given_nothing"] },
      [],
    ],
    [
      "a visit's price paid by its link, or in the app",
      "payments",
      { event: "payment_made", facts: ["visit_price_paid"] },
      ["link_paid_v1"],
    ],
    [
      "a UPI payment ops recorded",
      "payments",
      { event: "payment_made", facts: ["upi_payment_recorded"] },
      ["upi_received_v1"],
    ],
    [
      "an order's payment ops recorded",
      "payments",
      { event: "payment_made", facts: ["order_payment_recorded"] },
      ["custom_order_paid_v1"],
    ],
    ["an advance, an add-on or an order paid by its link", "payments", { event: "payment_made" }, []],
    [
      "an order refunded",
      "payments",
      { event: "refund_made", facts: ["order_refunded"] },
      ["custom_order_refunded_v1"],
    ],
    [
      "a visit closed with nothing done, its payment returned",
      "payments",
      { event: "refund_made", facts: ["visit_given_back"] },
      ["fit_refunded_v1"],
    ],
    ["a refund ops made, or one told with a cancel", "payments", { event: "refund_made" }, []],
    [
      "their own patch, nothing booked, a demo done or not",
      "own",
      { facts: ["own_patch", "agreed_to_launches"] },
      ["own_patch_welcome_v1", "own_patch_nudge_v1"],
    ],
    [
      "their own patch, a demo booked since",
      "own",
      { facts: ["own_patch", "agreed_to_launches", "visit_booked_or_own_service_done"] },
      ["own_patch_welcome_v1"],
    ],
    [
      "their own patch, no longer worn",
      "own",
      { at: { may_welcome: ["agreed_to_launches"] }, facts: ["agreed_to_launches"] },
      ["own_patch_welcome_v1"],
    ],
  ])("for %s", (_, flow, run, said) => {
    expect(walk(flow, run)).toEqual(said);
  });
});

describe("the flows a release brings", () => {
  it("are all on and published, and each could be published again", () => {
    expect(FLOWS).toHaveLength(17);
    for (const { id, on, published, definition, locks } of FLOWS) {
      expect({ id, on, published, problems: publishProblems(definition, locks) }).toEqual({
        id,
        on: true,
        published: true,
        problems: [],
      });
    }
  });

  it("own each kind of message once, in every text it may go as, but for those left out by name", () => {
    for (const [kind, [flow, ...templates]] of Object.entries(KINDS)) {
      const owners = templates.map(ownersOf);
      expect({ kind, owners }).toEqual({ kind, owners: templates.map(() => (flow === null ? [] : [flow])) });
    }
    for (const [template, flow] of Object.entries(NO_KIND)) expect(ownersOf(template)).toEqual([flow]);
  });

  it("leave no template of the code without a kind or a name here", () => {
    const next = new Set<string>(Object.values(NEXT_VERSION));
    const placed = new Set<string>([
      ...Object.values(KINDS).flatMap(([, ...templates]) => templates),
      ...Object.keys(NO_KIND),
      ...NO_FLOW,
    ]);
    expect(Object.keys(TEMPLATES).filter((name) => !next.has(name) && !placed.has(name))).toEqual([]);
  });

  it("name templates that have rows, but for the sign-in code, which is never read from them", () => {
    const rows = new Set(
      db
        .prepare("SELECT DISTINCT message FROM message_template_versions")
        .all()
        .map((row) => row.message),
    );
    const named = FLOWS.flatMap(({ definition }) => messagesOf(definition.steps).map((each) => each.template));
    expect(named.filter((template) => !rows.has(template))).toEqual(["login_code_v1"]);
  });

  it("wait as long as the code does", () => {
    const waits: readonly (readonly [string, string, unknown])[] = [
      ["after", "few_hours", { hours: 3 }],
      ["fit", "few_hours", { hours: 3 }],
      ["service", "few_hours", { hours: 3 }],
      ["own", "few_hours", { hours: 3 }],
      ["after", "two_days", { days: 2 }],
      ["after", "week", { days: 7 }],
      ["fit", "week", { days: REVIEW_REQUEST_DAY }],
      ["day", "two_hours_before", { minutes: CONSULTATION_SOON_MINUTES }],
    ];
    for (const [flow, id, by] of waits) expect(step(flow, id)).toMatchObject({ until: { by } });
    const late: readonly (readonly [string, string, unknown])[] = [
      ["after", "follow_up", { hours: FOLLOW_UP_WITHIN_HOURS - 3 }],
      ["fit", "aftercare", { hours: FOLLOW_UP_WITHIN_HOURS - 3 }],
      ["service", "invite", { hours: FOLLOW_UP_WITHIN_HOURS - 3 }],
      ["own", "care", { hours: FOLLOW_UP_WITHIN_HOURS - 3 }],
      ["day", "on_the_way", { minutes: STILL_HELPS_MINUTES.on_the_way }],
      ["day", "at_gate", { minutes: STILL_HELPS_MINUTES.at_gate }],
      ["day", "running_late", { minutes: STILL_HELPS_MINUTES.running_late }],
    ];
    for (const [flow, id, by] of late) expect(step(flow, id)).toMatchObject({ late: by });
    const again = { sent: ["soon"], within: { hours: (2 * CONSULTATION_SOON_MINUTES) / 60 } };
    expect(step("day", "told_soon")).toMatchObject({ paths: [{ when: [again], next: "told_wait" }] });
    expect(step("day", "told_wait")).toMatchObject({ until: { after: { step: "soon" }, by: again.within } });
  });

  it("have their waits in order as the settings come, and not where the first check-in goes past the review", () => {
    const fallback = ({ setting: name, key }: { setting: string; key?: string | undefined }) => {
      const setting = settingNamed(name);
      const value = setting?.fallback;
      const held = typeof value === "object" && key !== undefined ? value[key] : value;
      return typeof held === "number" ? held : null;
    };
    expect(FLOWS.flatMap(({ definition }) => swappedWaits(definition, fallback))).toEqual([]);
    // What a publish is refused for (src/policy/flow-checks.ts): a check-in on the wrong side of the review's day.
    const fit = (first: number, second: number) =>
      FLOWS.filter(({ id }) => id === "fit").flatMap(({ definition }) =>
        swappedWaits(definition, ({ key }) => (key === "first" ? first : second)),
      );
    expect(fit(10, 21)).toEqual([
      { step: "first_days", before: "week" },
      { step: "first_days", before: "day_none" },
    ]);
    expect(fit(2, 6)).toContainEqual({ step: "week", before: "weeks" });
    expect(fit(REVIEW_REQUEST_DAY, REVIEW_REQUEST_DAY + 1)).toEqual([]);
  });

  it("hold each wait that left Settings, at the step Find a setting opens", () => {
    expect(new Set(settings.inFlows.map(({ flow }) => flow))).toEqual(
      new Set([...Object.values(SET_IN_FLOWS), "next"]),
    );
    for (const { flow, step: id } of settings.inFlows)
      expect(step(flow, id), `${flow}#${id}`).toMatchObject({ id, kind: "wait" });
  });

  it("link to settings that are there, by a key each has, in the unit it is in", () => {
    const text = FLOWS.map(({ definition }) => JSON.stringify(definition)).join("\n");
    const links = [...text.matchAll(/"(\w+)":\{"setting":"(\w+)"(?:,"key":"(\w+)")?(?:,"plus":\d+)?\}/g)];
    expect(new Set(links.map(([, , setting, key]) => [setting, key].filter(Boolean).join(".")))).toEqual(
      new Set([
        "arrival_notice_min",
        "move_proposal_hours",
        "check_in_days.first",
        "check_in_days.second",
        "credit_reminder_days.first",
        "credit_reminder_days.last",
        "booking_days.reminder_before_due",
        "own_patch_nudge_days",
      ]),
    );
    expect(FLOWS.flatMap(({ definition }) => linksOf(definition))).toHaveLength(links.length);
    for (const [, unit, name = "", key] of links) {
      const setting = settingNamed(name);
      if (setting === undefined || isChoice(setting)) throw new Error(`${name} is no number`);
      const { fallback } = setting;
      const value = typeof fallback === "object" && key !== undefined ? fallback[key] : fallback;
      expect({ name, unit: setting.unit, value: typeof value }).toEqual({ name, unit, value: "number" });
    }
  });

  it("lock what tells of money and of an arrival, and the sign-in code", () => {
    const loose = FLOWS.filter(({ locked }) => !locked).flatMap(({ definition, locks }) =>
      messagesOf(definition.steps)
        .filter(({ template }) => isTransactional(template) || template === "technician_arrived_v1")
        .filter(({ id }) => locks[id] !== "all"),
    );
    expect(loose).toEqual([]);
    expect(FLOWS.filter(({ locked }) => locked).map(({ id }) => id)).toEqual(["payments", "code", "account"]);
  });

  it("lock whole each branch and wait on the way to a locked step, or an edit there would hold it back", () => {
    const loose = FLOWS.filter(({ locked }) => !locked).flatMap(({ id: flow, definition, locks }) =>
      definition.steps
        .filter(({ id, kind }) => (kind === "branch" || kind === "wait") && locks[id] !== "all")
        .filter((each) =>
          [...reached(definition, followsOf(definition, each), () => true)].some(({ id }) => id in locks),
        )
        .map(({ id }) => `${flow}.${id}`),
    );
    expect(loose).toEqual([]);
  });

  it("lock at least the place of each message that goes at once", () => {
    const isTimed = (step: FlowStep) => step.kind === "wait" && !("events" in step.until);
    const loose = FLOWS.filter(({ locked }) => !locked).flatMap(({ id: flow, definition, locks }) =>
      messagesOf([...reached(definition, definition.steps.slice(0, 1), (step) => !isTimed(step))])
        .filter(({ id }) => !(id in locks))
        .map(({ id }) => `${flow}.${id}`),
    );
    expect(loose).toEqual([]);
  });

  it("use every event and fact there is, but for the two events no flow starts from yet", () => {
    const text = db
      .prepare("SELECT definition FROM flow_versions")
      .all()
      .map((row) => String(row.definition))
      .join("\n");
    const unused = [...FLOW_EVENTS, ...FLOW_FACTS].filter((name) => !text.includes(`"${name}"`));
    expect(unused).toEqual(["number_left", "messaged_us"]);
  });
});
