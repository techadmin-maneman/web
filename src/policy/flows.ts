// What a flow is: what starts it, who it is for, and its steps, each naming the step that follows. A flow is rows
// (src/domain/flows/), checked by these schemas and `problemsOf` whenever it is read. Nothing here names who carries a
// message or places a call.

import { z } from "zod";

import { FLOW_CHANGES } from "./flow-changes.ts";

const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
/** A fall-off's own: its branch's ID, a dot and a name; or a name alone, for one of the whole flow or of a path aside. */
const FallId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}(\.[a-z0-9_-]{1,63})?$/);

/** What can start a flow, or end a wait inside one. */
export const FLOW_EVENTS = [
  "number_left",
  "messaged_us",
  "tryon_done",
  "area_not_served",
  "area_opened",
  // The site answered a booking it did not take as asked.
  "site_booking_answered",
  "visit_booked",
  "visit_moved",
  "move_proposed",
  "visit_cancelled",
  // A booking paid for or held that could not be made or moved.
  "booking_given_back",
  "technician_on_the_way",
  "technician_at_gate",
  "technician_running_late",
  "technician_arrived",
  "client_not_home",
  "no_show_ruled",
  "dispute_ruled",
  "demo_done",
  "fit_done",
  "service_done",
  "own_patch_service_done",
  "service_due",
  "payment_asked",
  // A payment apart from the one a booking is made with, whatever it is for; it is about the payment.
  "payment_made",
  "nothing_to_pay",
  // Money given back, whatever for; it is about the refund.
  "refund_made",
  "credits_ending",
  // Once for each side of the referral: the friend, and whoever referred them.
  "friend_fitted",
  "referral_ruled",
  "own_patch_marked",
  "batch_recalled",
  "code_asked",
  "concern_raised",
  "concern_answered",
  "deletion_asked",
  "deletion_ruled",
] as const;
const Event = z.enum(FLOW_EVENTS);

/** What a branch may ask of the person, or of what the flow is about, as they stand when it is reached. */
export const FLOW_FACTS = [
  // The person.
  "agreed_to_launches",
  // That, or never asked about launches and agreed to be contacted or told of visits.
  "lets_us_tell_of_launches",
  "agreed_to_visits",
  // Marked lost themselves, whatever came of a demo.
  "person_lost",
  "on_order",
  "own_patch",
  "own_patch_welcomed",
  "questions_left",
  "review_asked",
  // Since the demo: a first fit that stands, and one whether or not it was called off.
  "fit_booked",
  "fit_was_booked",
  // At any time: a service of their own patch booked or done, and any visit booked or such a service done. A demo done
  // is neither.
  "own_service_booked_or_done",
  "visit_booked_or_own_service_done",
  // The place on the waiting list.
  "asked_to_be_told",
  // They gave a city and no pincode.
  "city_alone",
  // Of this place, or of its city by another place of theirs.
  "told_of_opening",
  // Why the site did not take a booking as asked.
  "already_booked",
  "books_in_app",
  "address_not_served",
  "address_on_account",
  // The visit. A demo is one alone or with the fit after it, which `one_visit` is.
  "demo",
  "one_visit",
  // The demo ended with a reason for not going ahead.
  "demo_lost",
  "pays_in_app",
  "replacement",
  "own_patch_service",
  "second_service",
  "visit_cancelled",
  "missed_by_us",
  "booked_since",
  "service_overdue",
  // What paid for it, and what became of that.
  "paid",
  "paid_by_credit",
  "covered_by_code",
  "pays_at_visit",
  "charged",
  "refunded",
  "part_refunded",
  "credit_back",
  "credit_kept",
  // Owed back, and its grant could no longer take it.
  "credit_gone",
  "was_a_move",
  // The payment asked for is an advance on a fit.
  "advance",
  // The payment made: a custom order's, or one by UPI at a visit, that ops recorded; or a visit's own price, by the first
  // payment link of ours for it, or for each approval asked in the app, so one refunded and asked again is told twice.
  // No other is told of, such as an advance, an add-on's, or a custom order's by its link.
  "order_payment_recorded",
  "upi_payment_recorded",
  "visit_price_paid",
  // The refund: a custom order's; or a visit's payment given back because the fit was decided against or their own patch
  // could not be serviced, at the close or after it. Where ops had refunded all of it before the close, the close tells of
  // it and no refund is made then. No other is told of here: one ops make says nothing, and a cancel's or a no-show's is
  // told with its ruling.
  "order_refunded",
  "visit_given_back",
  "credits_used",
  // The referral, from the side this run is for.
  "referrer",
  "referral_held",
  "referral_refused",
  "given_nothing",
  "friend_given_nothing",
  "both_given_the_same",
  // The deletion asked for.
  "deletion_refused",
] as const;
const Fact = z.enum(FLOW_FACTS);

/** A link to the setting that holds a number, and what is added to it, for a wait that ends that long after another. */
const Link = z.strictObject({
  setting: z.string().min(1),
  key: z.string().min(1).optional(),
  plus: z.int().min(1).max(30).optional(),
});
/** A number of its own, or a link to a setting. */
const amount = (least: number) => z.union([z.int().min(least).max(365), Link]);
const lengthFrom = (least: number) =>
  z.union([
    z.strictObject({ days: amount(least) }),
    z.strictObject({ hours: amount(least) }),
    z.strictObject({ minutes: amount(least) }),
  ]);
/** How long: days are India's calendar days, hours and minutes are exact. */
const Length = lengthFrom(1);
/** How far a wait is from its moment: none at all for the moment itself. */
const Distance = lengthFrom(0);
type Length = z.infer<typeof Length>;

/**
 * What a wait counts from: what started the flow, a time what it is about has, or an earlier step. `visit` is the start
 * the visit is booked for, as it stands now, never when the technician came or finished.
 */
const Moment = z.union([z.enum(["trigger", "visit", "service_due", "credits_end"]), z.strictObject({ step: Id })]);

/** What each kind of step can come to. A branch reads these of the steps before it. */
const STEP_RESULTS = {
  message: ["sent", "not_sent", "replied"],
  call: [
    "done",
    "asked_for_person",
    "asked_not_to_be_called",
    "call_later",
    "wrong_number",
    "no_answer",
    "busy",
    "voicemail",
    "failed",
  ],
  wait: ["came", "nothing_came"],
  branch: [],
  end: [],
} as const satisfies Record<string, readonly string[]>;
type StepKind = keyof typeof STEP_RESULTS;

/** The kinds this release can run. A flow with any other is read and shown, and refused at publishing. */
const RUNNABLE: ReadonlySet<StepKind> = new Set<StepKind>(["message", "wait", "branch", "end"]);

/** One question of a branch. An answer that is missing, or does not fit its type, meets none of them. */
const Condition = z.union([
  z.strictObject({ fact: Fact }),
  z.strictObject({ not: Fact }),
  // The event that started the flow, or ended its last wait.
  z.strictObject({ event: Event }),
  // No longer than this since that event.
  z.strictObject({ within: Length }),
  // One of these messages went within this, in this run or an earlier one about the same subject; one day is today.
  z.strictObject({ sent: z.array(Id).min(1), within: Length }),
  z.strictObject({ step: Id, result: z.string().min(1) }),
  z.strictObject({ step: Id, answer: Id, is: z.union([z.boolean(), z.string().min(1)]) }),
  z.strictObject({ step: Id, answer: Id, known: z.literal(true) }),
]);

type Condition = z.infer<typeof Condition>;

const Ask = z.discriminatedUnion("type", [
  z.strictObject({ key: Id, name: z.string().min(1), type: z.enum(["yes_no", "day", "number", "words"]) }),
  z.strictObject({
    key: Id,
    name: z.string().min(1),
    type: z.literal("one_of"),
    options: z.array(z.string().min(1)).min(2),
  }),
]);

const Message = z.strictObject({
  id: Id,
  kind: z.literal("message"),
  /** The message it sends, by `message_template_versions.message`. */
  template: z.string().min(1),
  goes: z.enum(["any_time", "from_reminder_hour"]),
  /** How late it may still go once due: past that it is not sent, and the flow goes on. */
  late: z.union([z.enum(["any", "same_day", "until_next_wait", "until_moment"]), Length]),
  /** Held back while any of these is met: it goes once none is, unless `late` has run out by then. */
  unless: z.array(Condition).min(1).optional(),
  off: z.literal(true).optional(),
  next: Id,
});
const Call = z.strictObject({
  id: Id,
  kind: z.literal("call"),
  /** What it says; empty in a language not written yet. */
  script: z.strictObject({ en: z.string(), hi: z.string() }),
  asks: z.array(Ask),
  tries: z.int().min(1).max(10),
  /** The hours of the day in India it may be placed between. */
  hours: z
    .strictObject({ from: z.int().min(0).max(23), to: z.int().min(1).max(24) })
    .refine(({ from, to }) => from < to, "the hours end before they start"),
  /** The longest the flow waits for its result, and what follows without one. */
  longest: Length,
  if_none: Id,
  off: z.literal(true).optional(),
  next: Id,
});
const Wait = z.strictObject({
  id: Id,
  kind: z.literal("wait"),
  until: z.union([
    /**
     * `if_past`: where someone goes for whom the time had come before what the flow is about was there, such as the
     * visit booked or the credits given; `next` without one. A time in days had come on that day itself.
     */
    z.strictObject({ before: Moment, by: Distance, if_past: Id.optional() }),
    z.strictObject({ after: Moment, by: Distance, if_past: Id.optional() }),
    /** `longest` and what follows without the event; both null to wait as long as it takes. */
    z.strictObject({ events: z.array(Event).min(1), longest: Length.nullable(), if_none: Id.nullable() }),
  ]),
  next: Id,
});
/** Where someone goes when something changes while they are on a path: a step, or back to where they were before it. */
const Fall = z.union([
  z.strictObject({ id: FallId, happens: z.enum(FLOW_CHANGES), next: Id }),
  z.strictObject({ id: FallId, happens: z.enum(FLOW_CHANGES), back: z.literal(true) }),
]);
export type Fall = z.infer<typeof Fall>;

const Branch = z.strictObject({
  id: Id,
  kind: z.literal("branch"),
  /** Taken in order: the first with any of its conditions met. */
  paths: z.array(z.strictObject({ when: z.array(Condition).min(1), next: Id, falls: z.array(Fall).optional() })).min(1),
  otherwise: Id,
  /** The fall-offs of the path of everyone else. */
  else_falls: z.array(Fall).optional(),
});
const End = z.strictObject({
  id: Id,
  kind: z.literal("end"),
  outcome: z.enum(["done", "nothing_sent", "care_task"]),
});
const Step = z.discriminatedUnion("kind", [Message, Call, Wait, Branch, End]);
export type FlowStep = z.infer<typeof Step>;

/**
 * How often one event may start a flow for a person; a subject is what the event is about, such as a visit. `anew` is
 * every time, and ends the run such a start began before about the same subject.
 */
const Often = z.enum(["every_time", "anew", "once_a_subject", "once_a_person"]);

/** One version of a flow. The first step is where it starts. */
export const FlowDefinition = z.strictObject({
  starts: z.array(z.strictObject({ event: Event, often: Often })).min(1),
  /** Who it takes: all of these true of them. */
  only_for: z.array(Fact),
  /** When a run ends early, for good: any of these true as a step is reached. Only for what cannot come undone. */
  leaves: z.array(Fact),
  steps: z.array(Step).min(1),
  /**
   * The fall-offs of the whole flow, at any step. A version that has the list, empty or not, holds each run at a place
   * (./flow-place.ts); one without it is walked from its start (./flow-walk.ts).
   */
  falls: z.array(Fall).optional(),
  /** The paths only a fall-off of the whole flow leads to, each with its name. */
  asides: z.array(z.strictObject({ id: Id, name: z.string().min(1), next: Id, falls: z.array(Fall) })).optional(),
});
export type FlowDefinition = z.infer<typeof FlowDefinition>;

/**
 * What of a flow may not change, by step, kept outside its versions so that no edit loosens it: "all" of a step, or its
 * "place", whose words may change, which may be switched off and may have steps added after it.
 */
export const StepLocks = z.record(Id, z.enum(["all", "place"]));
export type StepLocks = z.infer<typeof StepLocks>;

/** Every step a step may lead to. */
function followsOf(step: FlowStep): string[] {
  switch (step.kind) {
    case "message":
      return [step.next];
    case "call":
      return [step.next, step.if_none];
    case "wait": {
      const other = "events" in step.until ? step.until.if_none : step.until.if_past;
      return typeof other === "string" ? [step.next, other] : [step.next];
    }
    case "branch":
      return [...step.paths.map((path) => path.next), step.otherwise];
    case "end":
      return [];
  }
}

type Steps = ReadonlyMap<string, FlowStep>;

/** The steps reached from `from`, itself only where the way leads back to it. */
export function reachedFrom(steps: Steps, from: string): ReadonlySet<string> {
  const reached = new Set<string>();
  const left = [from];
  for (let id = left.pop(); id !== undefined; id = left.pop()) {
    const step = steps.get(id);
    for (const next of step === undefined ? [] : followsOf(step)) {
      if (reached.has(next)) continue;
      reached.add(next);
      left.push(next);
    }
  }
  return reached;
}

/** What a step asks: a branch to choose its path, a message whether to hold back. */
function conditionsOf(step: FlowStep): Condition[] {
  if (step.kind === "branch") return step.paths.flatMap(({ when }) => when);
  return step.kind === "message" ? (step.unless ?? []) : [];
}

/** What is wrong with a condition that reads another step; null where nothing is. */
function conditionProblem(steps: Steps, at: string, condition: Condition): string | null {
  if ("sent" in condition) {
    const other = condition.sent.find((id) => steps.get(id)?.kind !== "message");
    return other === undefined ? null : `${at} asks if ${other} was sent, which is no message here`;
  }
  if (!("step" in condition)) return null;
  const read = steps.get(condition.step);
  if (read === undefined || !reachedFrom(steps, read.id).has(at)) return `${at} reads ${condition.step}, not before it`;
  if ("result" in condition) {
    const results: readonly string[] = STEP_RESULTS[read.kind];
    return results.includes(condition.result) ? null : `${at} reads ${condition.result}, no result of ${read.id}`;
  }
  const ask = read.kind === "call" ? read.asks.find((each) => each.key === condition.answer) : undefined;
  if (ask === undefined) return `${at} reads ${condition.answer}, which ${read.id} does not ask`;
  if ("known" in condition) return null;
  const fits =
    ask.type === "yes_no"
      ? typeof condition.is === "boolean"
      : ask.type === "one_of" && ask.options.some((option) => option === condition.is);
  return fits ? null : `${at} reads an answer ${condition.answer} cannot have`;
}

/** Whether a path taken because a message went leads to a step: it may count from that message, whichever run sent it. */
const isAfterSent = (steps: Steps, message: string, id: string): boolean =>
  [...steps.values()].some(
    (step) =>
      step.kind === "branch" &&
      step.paths.some(
        ({ when, next }) => next === id && when.every((each) => "sent" in each && each.sent[0] === message),
      ),
  );

function stepProblems(steps: Steps, step: FlowStep): string[] {
  const missing = followsOf(step)
    .filter((id) => !steps.has(id))
    .map((id) => `${step.id} leads to ${id}, which is missing`);
  const loops = reachedFrom(steps, step.id).has(step.id) ? [`${step.id} leads back to itself`] : [];
  if (step.kind !== "wait") {
    const reads = conditionsOf(step).map((each) => conditionProblem(steps, step.id, each));
    return [...missing, ...loops, ...reads.filter((problem) => problem !== null)];
  }
  if ("events" in step.until) {
    const halfSet = (step.until.longest === null) !== (step.until.if_none === null);
    return [...missing, ...loops, ...(halfSet ? [`${step.id} says only one of how long and what then`] : [])];
  }
  const moment = "before" in step.until ? step.until.before : step.until.after;
  const early =
    typeof moment === "object" &&
    !reachedFrom(steps, moment.step).has(step.id) &&
    !isAfterSent(steps, moment.step, step.id);
  return [...missing, ...loops, ...(early ? [`${step.id} counts from ${moment.step}, not before it`] : [])];
}

/** What of a step can never come about: an event it asks after, or the time a message has until. */
function neverProblems(steps: Steps, starts: FlowDefinition["starts"], step: FlowStep): string[] {
  const waits = [...steps.values()].filter((each) => each.kind === "wait");
  const before = waits.filter((wait) => reachedFrom(steps, wait.id).has(step.id));
  const events = new Set<string>([
    ...starts.map(({ event }) => event),
    ...before.flatMap(({ until }) => ("events" in until ? until.events : [])),
  ]);
  const unasked = conditionsOf(step).flatMap((each) =>
    "event" in each && !events.has(each.event) ? [`${step.id} asks after ${each.event}, which cannot have come`] : [],
  );
  if (step.kind !== "message") return unasked;
  const after = reachedFrom(steps, step.id);
  const endless =
    (step.late === "until_next_wait" && !waits.some(({ id }) => after.has(id))) ||
    (step.late === "until_moment" && !before.some(({ until }) => !("events" in until)));
  return endless ? [...unasked, `${step.id} may go until a wait that is not there`] : unasked;
}

/** Every fall-off of a version: of its paths, of the whole flow, and of the paths aside. */
const fallsOf = ({ steps, falls = [], asides = [] }: FlowDefinition): Fall[] => [
  ...steps.flatMap((step) =>
    step.kind === "branch" ? [...step.paths.flatMap((path) => path.falls ?? []), ...(step.else_falls ?? [])] : [],
  ),
  ...falls,
  ...asides.flatMap((aside) => aside.falls),
];

/** What is wrong with how a version moves people as things change. */
function fallProblems(flow: FlowDefinition): string[] {
  const falls = fallsOf(flow);
  const { steps, asides = [] } = flow;
  if (flow.falls === undefined)
    return falls.length + asides.length === 0 ? [] : ["it has fall-offs, and does not say it holds a place"];
  const ids = new Set(steps.map(({ id }) => id));
  return [
    ...(flow.leaves.length === 0 ? [] : ["it holds a place, and leaves by a fact and no fall-off"]),
    ...steps
      .filter((step) => step.kind === "message" && step.unless !== undefined)
      .map(({ id }) => `${id} is held back by a condition no path shows`),
    ...(new Set(falls.map(({ id }) => id)).size === falls.length ? [] : ["two fall-offs have one ID"]),
    ...falls
      .filter((fall) => "next" in fall && !ids.has(fall.next))
      .map((fall) => `the fall-off ${fall.id} leads nowhere`),
    ...asides.filter(({ next }) => !ids.has(next)).map(({ id }) => `the path ${id} leads nowhere`),
    ...flow.falls.filter((fall) => "back" in fall).map(({ id }) => `${id} goes back, from no path`),
  ];
}

/** What is wrong with a flow's steps, past their shape; empty for one that can be walked from its start to an end. */
export function problemsOf(flow: FlowDefinition, locks: StepLocks = {}): string[] {
  const { starts, steps: list, asides = [] } = flow;
  const steps: Steps = new Map(list.map((step) => [step.id, step]));
  const [first] = list;
  const led = [...fallsOf(flow), ...asides].flatMap((each) => ("next" in each ? each.next : []));
  const reached = new Set([
    ...led,
    ...[...led, ...(first === undefined ? [] : [first.id])].flatMap((id) => [...reachedFrom(steps, id)]),
  ]);
  return [
    ...(new Set(starts.map(({ event }) => event)).size === starts.length ? [] : ["one event starts it twice"]),
    ...(steps.size === list.length ? [] : ["two steps have one ID"]),
    ...list.flatMap((step) => [...stepProblems(steps, step), ...neverProblems(steps, starts, step)]),
    ...fallProblems(flow),
    ...list.filter((step) => step !== first && !reached.has(step.id)).map((step) => `nothing leads to ${step.id}`),
    ...Object.keys(locks)
      .filter((id) => !steps.has(id))
      .map((id) => `${id} is locked and missing`),
  ];
}

/** Why a version may not be published; empty where it may. Locks that cannot be read, null, let nothing be. */
export const publishProblems = (definition: FlowDefinition, locks: StepLocks | null): string[] => [
  ...(locks === null ? ["its locks cannot be read"] : []),
  ...problemsOf(definition, locks ?? {}),
  ...definition.steps
    .filter((step) => !RUNNABLE.has(step.kind))
    .map((step) => `${step.id} is a ${step.kind}, which cannot run yet`),
];

/** The lengths a step holds: how long it waits, how late it may go, how long since. */
function lengthsOf(step: FlowStep): Length[] {
  const asked = conditionsOf(step).flatMap((each) => ("within" in each ? [each.within] : []));
  switch (step.kind) {
    case "message":
      return typeof step.late === "object" ? [step.late, ...asked] : asked;
    case "call":
      return [step.longest];
    case "wait": {
      const length = "events" in step.until ? step.until.longest : step.until.by;
      return length === null ? [] : [length];
    }
    case "branch":
      return asked;
    case "end":
      return [];
  }
}

/** A length that is a setting's: its name, and the figure of it where it holds several. */
export type SettingLink = Omit<z.infer<typeof Link>, "plus">;

/** The number an amount stands at: its own, or its setting's with what is added; null where that names none. */
export function amountNow(
  amount: number | z.infer<typeof Link>,
  valueOf: (link: SettingLink) => number | null,
): number | null {
  if (typeof amount === "number") return amount;
  const { plus = 0, ...link } = amount;
  const value = valueOf(link);
  return value === null ? null : value + plus;
}

/** Every setting a flow's lengths link to, in the order of its steps. */
export const linksOf = ({ steps }: FlowDefinition): SettingLink[] =>
  steps
    .flatMap(lengthsOf)
    .flatMap((length): (number | z.infer<typeof Link>)[] => Object.values(length))
    .flatMap((amount) => {
      if (typeof amount === "number") return [];
      const { plus: _, ...link } = amount;
      return [link];
    });

/** When a wait for a time ends: what it counts from, in days or minutes, and how many after it; null for any other. */
function timeOf(step: FlowStep, valueOf: (link: SettingLink) => number | null) {
  if (step.kind !== "wait" || "events" in step.until) return null;
  const { until } = step;
  const moment = "before" in until ? until.before : until.after;
  const [by] = Object.entries(until.by);
  if (by === undefined) return null;
  const [unit, amount] = by;
  const given = amountNow(amount, valueOf);
  if (given === null) return null;
  const from = typeof moment === "object" ? `step ${moment.step}` : moment;
  const length = unit === "hours" ? given * 60 : given;
  return { counts: `${unit === "days" ? "days" : "minutes"} from ${from}`, at: "before" in until ? -length : length };
}

/**
 * The waits that come before one they follow, with the settings as they stand: what is sent after such a wait is late
 * from the start. Only waits from one moment are held against each other, and days never against hours or minutes.
 */
export function outOfOrder({ steps: list }: FlowDefinition, valueOf: (link: SettingLink) => number | null): string[] {
  const steps: Steps = new Map(list.map((step) => [step.id, step]));
  return list.flatMap((earlier) => {
    const first = timeOf(earlier, valueOf);
    if (first === null) return [];
    const after = reachedFrom(steps, earlier.id);
    return list.flatMap((later) => {
      const then = after.has(later.id) ? timeOf(later, valueOf) : null;
      const early = then !== null && then.counts === first.counts && then.at < first.at;
      return early ? [`${later.id} comes before ${earlier.id}, which it follows`] : [];
    });
  });
}
