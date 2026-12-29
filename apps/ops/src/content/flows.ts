// The Flows page's words (Settings, Care; docs/decisions/0436-flows-as-data.md). The page imports them itself, so they
// stay out of the console's first load. The steps' own words are put together in src/flows/step-words.ts.

import { dayTime } from "@maneman/web-kit/plain-date";
import type { FlowChange } from "@rules/policy/flow-changes.ts";
import type { FlowDefinition } from "@rules/policy/flows.ts";

type FlowEvent = FlowDefinition["starts"][number]["event"];
type FlowFact = FlowDefinition["leaves"][number];
type Audience = Exclude<Extract<FlowDefinition["only_for"][number], string>, FlowFact>;

/** What starts a flow, said after "Starts when". */
export const EVENTS: Readonly<Record<FlowEvent, string>> = {
  number_left: "someone leaves their number",
  messaged_us: "someone new messages us on WhatsApp",
  tryon_done: "a try-on is done",
  area_not_served: "someone asks for an area we don’t serve",
  area_opened: "an area opens",
  site_booking_answered: "the site doesn’t take a booking",
  visit_booked: "a visit is booked",
  visit_moved: "a visit is moved",
  move_proposed: "we ask to move a visit",
  visit_cancelled: "a visit is cancelled",
  booking_given_back: "a booking doesn’t go through",
  technician_on_the_way: "the technician sets off",
  technician_at_gate: "the technician is at the gate",
  technician_running_late: "the technician is running late",
  technician_arrived: "the technician arrives",
  client_not_home: "a client isn’t home",
  no_show_ruled: "a no-show is ruled on",
  dispute_ruled: "a dispute is ruled on",
  demo_done: "a demo is done",
  fit_done: "a fit is done",
  service_done: "a service is done",
  own_patch_service_done: "an own hair patch service is done",
  service_due: "a service is coming due",
  payment_asked: "a payment is asked for",
  payment_made: "a payment is made",
  nothing_to_pay: "a fit has nothing to pay",
  refund_made: "a refund is made",
  credits_ending: "free visits are running out",
  friend_fitted: "a referred friend is fitted",
  referral_ruled: "a referral is ruled on",
  own_patch_marked: "a client is marked as wearing their own hair patch",
  batch_recalled: "a batch is recalled",
  code_asked: "someone asks for a sign-in code",
  concern_raised: "a data concern is raised",
  concern_answered: "a data concern is answered",
  deletion_asked: "a client asks to be deleted",
  deletion_ruled: "a deletion is ruled on",
};

/** What a wait for something to happen says; any other says "Until" and the event. */
export const AWAITED: Readonly<Partial<Record<FlowEvent, string>>> = {
  visit_moved: "Until they move it",
  no_show_ruled: "Until ops rule on it",
  referral_ruled: "Until ops rule on it",
  concern_answered: "Until ops answer",
  deletion_ruled: "Until ops rule on it",
};

/** The list's own short line, where a flow has several starts or takes only some of them. */
export const STARTS_SHORT: Readonly<Record<string, string>> = {
  booking: "A demo is booked",
  service: "A second service is done",
  waitlist: "Someone asks for an area we don’t serve, or it opens",
  day: "A visit is booked or moved, and as the technician travels",
  payments: "A payment is asked for or made, and 3 more",
  moves: "A visit is moved, cancelled or missed, and 3 more",
  own: "A client wears their own hair patch",
  account: "A data concern or a deletion is asked for",
};

export const OFTEN: Readonly<Record<FlowDefinition["starts"][number]["often"], string>> = {
  every_time: "Every time",
  anew: "Every time, starting again",
  once_a_subject: "Once a visit",
  once_a_person: "Once a person",
};

/** Once for what the start is about, where that is not a visit. */
export const ONCE_FOR: Readonly<Partial<Record<FlowEvent, string>>> = {
  area_not_served: "Once an area",
  payment_asked: "Once a payment",
  payment_made: "Once a payment",
  refund_made: "Once a refund",
  batch_recalled: "Once a batch",
  move_proposed: "Once a proposal",
  dispute_ruled: "Once a dispute",
  booking_given_back: "Once a booking",
  credits_ending: "Once a set of visits",
  friend_fitted: "Once a friend",
  concern_raised: "Once a concern",
  deletion_asked: "Once a request",
};

/** What a path is for, as its label. */
export const FACTS: Readonly<Record<FlowFact, string>> = {
  agreed_to_launches: "WhatsApp about launches given",
  lets_us_tell_of_launches: "Takes our messages",
  agreed_to_visits: "Takes WhatsApp about visits",
  person_lost: "They’re lost",
  on_order: "A hair patch is on order",
  own_patch: "They wear their own hair patch",
  own_patch_welcomed: "They wear their own hair patch",
  questions_left: "Hair questions left",
  review_asked: "Review asked before",
  fit_booked: "A fit is booked",
  fit_was_booked: "A fit was booked",
  own_service_booked_or_done: "Own hair patch service booked or done",
  visit_booked_or_own_service_done: "A visit is booked or our service is done",
  asked_to_be_told: "Asked to be told",
  city_alone: "Gave a city, no pincode",
  told_of_opening: "Already told it opened",
  already_booked: "Already booked",
  books_in_app: "Has an account",
  address_not_served: "Address not served",
  address_on_account: "Address on the account differs",
  demo: "A demo",
  one_visit: "Demo and fit in one visit",
  demo_lost: "The demo was lost",
  pays_in_app: "Pays in the app",
  replacement: "A replacement",
  own_patch_service: "Service of their own hair patch",
  second_service: "A second service",
  visit_cancelled: "The visit was cancelled",
  missed_by_us: "We missed it",
  booked_since: "Booked since",
  service_overdue: "Already overdue",
  paid: "Paid",
  paid_by_credit: "Paid by a free visit",
  covered_by_code: "Covered by a code",
  pays_at_visit: "Pays at the visit",
  charged: "Charged",
  refunded: "Refunded",
  part_refunded: "Part refunded",
  credit_back: "Free visit given back",
  credit_kept: "Free visit used up",
  credit_gone: "Free visit had run out",
  was_a_move: "It was a move",
  advance: "An advance on a fit",
  order_payment_recorded: "For a custom order",
  upi_payment_recorded: "By UPI at the visit",
  visit_price_paid: "By our payment link",
  order_refunded: "A custom order",
  visit_given_back: "A fit not done",
  credits_used: "None are left",
  referrer: "The client who referred",
  referral_held: "Held for a check",
  referral_refused: "Refused",
  given_nothing: "Nothing given",
  friend_given_nothing: "Only they get visits",
  both_given_the_same: "Both get the same",
  deletion_refused: "Refused",
};

/** The same, where it is not so. */
export const NOT_FACTS: Readonly<Partial<Record<FlowFact, string>>> = {
  asked_to_be_told: "Didn’t ask to be told",
  agreed_to_launches: "WhatsApp about launches not given",
  agreed_to_visits: "Takes no WhatsApp about visits",
  own_patch: "No longer wear their own hair patch",
};

/**
 * The same, by flow and fact, where a flow means it otherwise: joining the waitlist asks to be told of its launch, so
 * only a no keeps it from them (src/domain/booking/city-waitlist.ts).
 */
export const NOT_FACTS_IN: Readonly<Record<string, string>> = {
  "waitlist.agreed_to_launches": "Said no to launches",
};

/** Who a flow is for besides: where they are with us, and what the visit is for. */
export const AUDIENCE: Readonly<Record<Audience, string>> = {
  lead: "Leads",
  consulted: "Demo done",
  fitted: "Fitted",
  active: "Active",
  a_fit: "A fit",
  a_service: "A service",
};

/** What a fall-off watches for, said after "If". */
export const CHANGES: Readonly<Record<FlowChange, string>> = {
  demo_lost: "The demo is lost",
  demo_put_right: "It’s put right",
  first_fit_booked: "A fit is booked",
  fit_booked_or_ordered: "A fit is booked, or a hair patch ordered",
  fit_or_order_called_off: "The fit or order is cancelled",
  own_patch_marked: "They start wearing their own hair patch",
  own_patch_unmarked: "They stop wearing their own hair patch",
  agreed_to_launches: "They agree to WhatsApp about launches",
  next_visit_booked: "A visit is booked",
  next_visit_called_off: "The visit is cancelled",
  visit_called_off: "The visit is cancelled",
  questions_answered: "They answer the hair questions",
  own_patch_visit_booked: "A visit is booked, or our service is done",
  own_patch_visit_called_off: "The visit is cancelled",
  lost_or_unmarked: "They’re lost, or stop wearing their own hair patch",
  person_put_right: "It’s put right",
  credits_used: "The last free visit is used",
  credits_given_back: "A free visit is given back",
  replied: "They reply",
};

/** How a step that reaches them went: a message's results, then a call's. */
export const RESULTS: Readonly<Record<string, string>> = {
  sent: "It went",
  not_sent: "It didn’t go",
  replied: "They replied",
  done: "Spoke to them",
  asked_for_person: "Asked for a person",
  asked_not_to_be_called: "Asked not to be called",
  call_later: "Asked to be called later",
  wrong_number: "Wrong number",
  no_answer: "No answer",
  busy: "Busy",
  voicemail: "Went to voicemail",
  failed: "Couldn’t connect",
  not_called: "Not called",
};

/** What a branch asks, by flow and step; any other says "Which?". */
export const ASKS: Readonly<Record<string, string>> = {
  "waitlist.asked": "Asked to be told?",
  "waitlist.told": "May we tell them?",
  "waitlist.city_agreed": "Takes our messages?",
  "booking.which": "What was booked?",
  "booking.pays": "How do they pay?",
  "site.why": "Why wasn’t it taken?",
  "day.which_reminder": "Which reminder?",
  "day.demo_soon": "Is it a demo?",
  "after.may_follow": "Fit booked already?",
  "after.going_ahead": "Nudge them?",
  "after.still_going_ahead": "Nudge them again?",
  "fit.may_ask": "May we ask for a review?",
  "service.agreed": "May we ask them to refer?",
  "payments.paid_how": "How is it paid?",
  "payments.whose_patch": "Whose hair patch?",
  "payments.agreed": "WhatsApp about visits?",
  "payments.which_link": "What is it for?",
  "payments.which_payment": "Which payment?",
  "payments.which_refund": "Which refund?",
  "moves.what_back": "What went back?",
  "moves.ruled": "What was ruled?",
  "moves.charged_how": "How had they paid?",
  "moves.dispute": "What was ruled?",
  "moves.given_back": "What didn’t go through?",
  "moves.move_back": "Refunded?",
  "credits.any_first": "Any visits left?",
  "credits.any_last": "Any still left?",
  "referrals.held": "Held for a check?",
  "referrals.allowed": "What was ruled?",
  "referrals.told_no": "Was anything held?",
  "referrals.whose_refused": "Who are we telling?",
  "referrals.whose": "Who are we thanking?",
  "referrals.referrer_given": "What do they get?",
  "referrals.friend_given": "What do they get?",
  "next.booked_yet": "Booked since?",
  "next.overdue": "Which reminder?",
  "next.still_due": "Booked by now?",
  "own.may_welcome": "May we welcome them?",
  "own.welcomed": "Nudge them?",
  "account.ruled": "What was ruled?",
};

/** The same, of a branch that asks whether something was within a length of time. */
export const ASKS_WITHIN: Readonly<Record<string, (length: string) => string>> = {
  "day.told_soon": (length) => `Told in the last ${length}?`,
  "day.in_time": (length) => `Told within ${length}?`,
};

/** What is left where no path of a branch is met; any other says "Everyone else", or "No" to a question of one path. */
export const OTHERWISE: Readonly<Record<string, string>> = {
  "waitlist.what": "Not served yet",
  "waitlist.asked": "Asked to be told",
  "waitlist.told": "Asked to be told",
  "booking.which": "Demo alone",
  "booking.pays": "Any other way",
  "day.what": "A visit is booked or moved",
  "day.which_reminder": "Everyone else",
  "day.demo_soon": "Any other visit",
  "day.in_time": "Later than that",
  "payments.which_link": "A visit",
  "payments.whose_patch": "Our hair patch",
  "moves.charged_how": "Not paid",
  "moves.dispute": "The charge stands",
  "referrals.held": "Nothing to check",
  "referrals.allowed": "Allowed",
  "referrals.told_no": "Something was held",
  "referrals.whose": "The friend",
  "referrals.whose_refused": "The friend",
  "referrals.referrer_given": "Each gets their own",
  "referrals.friend_given": "Free visits given",
  "next.still_due": "Not booked",
  "next.overdue": "Not yet",
  "account.ruled": "Deleted",
};

/** The visit a flow's waits count from, by flow, or by flow and step; any other says "the visit". */
export const COUNTED_VISIT: Readonly<Record<string, string>> = {
  after: "the demo",
  "day.two_hours_before": "the demo",
  fit: "the fit",
  service: "the service",
  own: "the service",
};

/** The message a wait counts from, by flow and step; any other says "the message". */
export const COUNTED_MESSAGE: Readonly<Record<string, string>> = {
  "own.welcome": "the welcome",
  "day.soon": "they were told",
};

/** A path's first wait, called by its path where the same wait stands on more than one. */
export const PLACES: Readonly<Record<string, string>> = {
  "after.week_own": "They wear their own hair patch",
  "after.day_own": "They wear their own hair patch",
  "after.week_booked": "A fit is booked or a hair patch is on order",
  "after.day_booked": "A fit is booked or a hair patch is on order",
  "after.week_none": "WhatsApp about launches not given",
  "after.day_none": "WhatsApp about launches not given",
  "own.own_lost": "They’re lost or no longer wear their own hair patch",
  "own.own_booked": "A visit is booked or our service is done",
  "next.past_booked": "Booked since",
  "credits.last_used": "None are left",
  "credits.out": "None are left",
};

/** A message's name, by flow and step. */
export const MESSAGES: Readonly<Record<string, string>> = {
  "tryon.result": "Try-on result",
  "waitlist.listed": "On the waitlist",
  "waitlist.listed_alert": "On the waitlist, we’ll tell you",
  "waitlist.launch": "We now come to you",
  "booking.demo_booked": "Demo booked",
  "booking.one_visit_booked": "Demo and fit booked",
  "booking.one_visit_booked_in_app": "Demo and fit booked, pay in the app",
  "site.already_booked": "Already booked",
  "site.book_in_app": "Book in the app",
  "site.not_served": "Address not served",
  "site.on_account": "Address on the account",
  "day.own_patch_reminder": "Tomorrow, own hair patch",
  "day.reminder_questions": "Tomorrow, with hair questions",
  "day.reminder": "Tomorrow",
  "day.soon": "Demo soon",
  "day.on_the_way": "On the way",
  "day.at_gate": "At the gate",
  "day.running_late": "Running late",
  "day.arrived": "Arrived",
  "after.follow_up": "After the demo",
  "after.nudge": "First fit nudge",
  "after.last_nudge": "Last fit nudge",
  "fit.aftercare": "Aftercare guide",
  "fit.first_check_in": "First check-in",
  "fit.review": "Review request",
  "fit.second_check_in": "Second check-in",
  "service.invite": "Invite a friend",
  "recall.notice": "Recall notice",
  "payments.booked": "Booked and paid",
  "payments.booked_own_patch": "Own hair patch service booked",
  "payments.booked_credit": "Booked with a free visit",
  "payments.booked_code": "Booked with a code",
  "payments.booked_at_visit": "Booked, pay at the visit",
  "payments.link": "Payment link",
  "payments.advance_link": "Advance link",
  "payments.order_paid": "Custom order paid",
  "payments.upi_received": "UPI received",
  "payments.link_paid": "Payment received",
  "payments.fitted_code": "Fitted with a code",
  "payments.order_refunded": "Custom order refunded",
  "payments.fit_refunded": "Fit refunded",
  "moves.moved": "Visit moved",
  "moves.proposed": "Can we move your visit?",
  "moves.missed_by_us": "We missed the visit",
  "moves.cancelled_credit": "Cancelled, free visit back",
  "moves.cancelled_credit_lost": "Cancelled, free visit used",
  "moves.cancelled_credit_gone": "Cancelled, free visit ran out",
  "moves.cancelled_refund": "Cancelled and refunded",
  "moves.cancelled": "Cancelled",
  "moves.missed": "Not home, charge due",
  "moves.charged_paid": "Not home, payment kept",
  "moves.charged_fee": "Not home, part refunded",
  "moves.charged_credit": "Not home, free visit used",
  "moves.waived": "Not home, no charge",
  "moves.waived_paid": "Not home, payment held for next time",
  "moves.waived_refund": "Not home, refunded",
  "moves.waived_credit": "Not home, free visit kept",
  "moves.waived_credit_back": "Not home, free visit back",
  "moves.waived_credit_gone": "Not home, free visit ran out",
  "moves.dispute_upheld": "Dispute, charge stands",
  "moves.dispute_refunded": "Dispute, refunded",
  "moves.dispute_credit_back": "Dispute, free visit back",
  "moves.dispute_credit_gone": "Dispute, free visit ran out",
  "moves.move_refunded": "Move failed, refunded",
  "moves.move_not_made": "Move failed",
  "moves.booking_refunded": "Booking failed, refunded",
  "moves.not_made": "Booking failed",
  "moves.not_made_credit": "Booking failed, free visit kept",
  "credits.first": "Free visits, first reminder",
  "credits.last": "Free visits, last reminder",
  "referrals.referrer_refused": "Referral refused, to the client",
  "referrals.friend_refused": "Referral refused, to the friend",
  "referrals.referrer_thanks": "Your friend joined",
  "referrals.referrer_only": "Your friend joined, visits for you",
  "referrals.referrer_same": "Your friend joined, visits for both",
  "referrals.referrer_each": "Your friend joined, visits for each",
  "referrals.friend_credited": "Welcome, free visits",
  "next.due_reminder": "Next service due",
  "next.overdue_reminder": "Next service overdue",
  "own.welcome": "Own hair patch welcome",
  "own.nudge": "Own hair patch nudge",
  "own.care": "Own hair patch care",
  "code.code": "Sign-in code",
  "account.concern_received": "Concern received",
  "account.concern_answered": "Concern answered",
  "account.deletion_done": "Account deleted",
  "account.deletion_refused": "Deletion refused",
};

const counted = (many: number, one: string, several: string): string => `${String(many)} ${many === 1 ? one : several}`;

/** What the steps' own words are made of (src/flows/step-words.ts). */
export const steps = {
  units: { days: ["day", "days"], hours: ["hour", "hours"], minutes: ["minute", "minutes"] },
  /** A length whose setting names no number. */
  someTime: "Some time",
  visit: "the visit",
  message: "the message",
  call: "the call",
  runOut: "they run out",
  due: "the service is due",
  begins: "it starts",
  until: (what: string) => `Until ${what}`,
  atMost: (length: string) => `${length} at most`,
  after: (length: string, what: string) => `${length} after ${what}`,
  before: (length: string, what: string) => `${length} before ${what}`,
  nextDay: "The next day",
  fromTime: (length: string, time: string) => `${length}, from ${time}`,
  dayBefore: (what: string) => `The day before ${what}`,
  theDay: (what: string) => `The day ${what}`,
  asSoonAs: (what: string) => `As soon as ${what}`,
  starts: (what: string) => `${what} starts`,
  not: (fact: string) => `Not: ${fact}`,
  within: (length: string) => `Within ${length}`,
  remindedToday: "Reminded today",
  toldWithin: (length: string) => `Told in the last ${length}`,
  didntGo: (message: string) => `${message} didn’t go`,
  answered: (name: string, answer: string) => `${name}: ${answer}`,
  yes: "yes",
  no: "no",
  known: "known",
  atOnce: "At once",
  fromHour: (hour: string) => `From ${hour}`,
  fromReminderHour: "From the reminder hour",
  thatDay: "that day only",
  orWithin: (length: string) => `or within ${length}`,
  which: "Which?",
  asked: (condition: string) => `${condition}?`,
  whatStarted: "What started it?",
  /** A branch that reads the messages and calls before it, by what it reads. */
  reads: {
    went: "Did it go?",
    replied: "Did they reply?",
    ended: "How did the call end?",
    said: "What did they say?",
  },
  /** Everyone else, where one path alone leaves a single thing for them to be. */
  rest: {
    went: "It went",
    didnt_go: "It didn’t go",
    yes_or_unknown: "Yes, or not known",
    no_or_unknown: "No, or not known",
  },
  unnamed: { message: "WhatsApp message", call: "Call" },
  nowhere: "Nowhere",
  ends: { done: "End", nothing_sent: "Nothing sent", care_task: "A task for Care" },
  reaches: (messages: number, calls: number): string =>
    [
      ...(messages > 0 ? [counted(messages, "message", "messages")] : []),
      ...(calls > 0 ? [counted(calls, "call", "calls")] : []),
    ].join(", ") || "Nothing sent",
};

/** The list of flows, and what stands at the head of one. */
const WORDS_TO_APPROVE = "New words to approve";

export const flows = {
  title: "Flows",
  find: "Find flows",
  none: "No flow matches.",
  columns: {
    flow: "Flow",
    starts: "Starts when",
    reaches: "Reaches them by",
    inIt: "In it now",
    status: "Status",
    toDo: "To do",
  },
  status: { locked: "Locked", on: "On", off: "Off", unpublished: "Not published" },
  /** What a flow never published waits for; one with words at WhatsApp says how many. */
  firstPublish: {
    empty: "No messages or calls yet",
    steps: "Steps to put right",
    words: "Words to approve",
    ready: "Ready to publish",
  },
  outOfOrder: "Step out of order",
  hasOutOfOrder: (flow: string) => `${flow} has a step out of order.`,
  swapped: (wait: string, before: string) => `“${wait}” comes after “${before}”, which it should come before.`,
  notPublished: (changes: number) => `${counted(changes, "change", "changes")} not published`,
  published: (at: string) => `Published ${dayTime(at)}`,
  withWhatsApp: (messages: number) => `${String(messages)} with WhatsApp`,
  /** What is to see to in a flow whose messages have new words, by where they stand. */
  newWords: {
    ...{ draft: WORDS_TO_APPROVE, not_received: WORDS_TO_APPROVE },
    approved: "New words approved",
    with_whatsapp: "New words with WhatsApp",
    refused: "New words refused by WhatsApp",
    unreadable: "New words can’t be read",
  },
  /** Of one ops published that nobody has come to since. */
  nobodyYet: "Nobody in it yet",
  inItNow: (clients: number, older: number) =>
    `${counted(clients, "client", "clients")} in it now${older === 0 ? "" : `, ${String(older)} on an older version`}`,
  inItShort: (clients: number) => `${String(clients)} in it now`,
  waiting: (clients: number) => `${String(clients)} waiting`,
  /** For the hours of promotional messages to open. */
  waitingFor: (clients: number, time: string) => `${String(clients)} waiting for ${time}`,
};

/** The labels of a step's ways out (src/flows/flow-tree.ts). */
export const tree = {
  yes: "Yes",
  no: "No",
  everyoneElse: "Everyone else",
  whenItComes: "When it comes",
  alreadyPast: "Already past",
  ifItDoesnt: "If it doesn’t",
};

/** A flow's own page: its canvas, and its steps on a phone. */
export const flowPage = {
  startsWhen: (event: string) => `Starts when ${event}`,
  waysIn: (many: number) => `${String(many)} ways in`,
  /** Where a flow takes only some of its start's visits: what starts it, and who it is for. */
  onlyFor: {
    demo: { starts: "a demo is booked", who: "Demos" },
    second_service: { starts: "a second service is done", who: "The second service" },
  } satisfies Partial<Record<FlowFact, { starts: string; who: string }>>,
  everyone: "Everyone",
  cameByLink: "Came by a campaign link",
  region: (flow: string) => `${flow}, its steps`,
  steps: "Steps",
  atAnyStep: "At any step",
  kinds: { message: "WhatsApp", call: "Call", branch: "Branch" },
  if: (change: string) => `If ${change}`,
  whereTheyWere: "Where they were",
  leadsNowhere: "Leads nowhere",
  goesTo: (place: string) => `Goes to “${place}”`,
  goesOnTo: (place: string) => `Goes on to “${place}”`,
  ofItsOwn: (steps: number) => `${counted(steps, "step", "steps")} of its own`,
  stepCount: (steps: number) => counted(steps, "step", "steps"),
  pastEnds: "Already past: ends",
  isSwapped: "Comes after the step below it",
  locked: "Locked",
  changed: "Changed, not published",
  off: "Off",
  withWhatsApp: "With WhatsApp",
  /** What a call's kind is waited on for, and a branch that asks what its call does not find out. */
  noKind: "No kind",
  /** Where there is none to choose yet. */
  noKindApproved: "No kind approved",
  gettingReady: "Getting ready",
  answerGone: "Answer gone",
  choiceGone: "Choice gone",
  /** A message's new words, on its card, but for those on their way to WhatsApp. */
  toApprove: "Words to approve",
  refused: "Refused",
  unread: "Can’t be read",
  inIt: (clients: number) => `· ${String(clients)} in it now`,
  beingCalled: (clients: number) => `${String(clients)} being called`,
  waitingForYes: (clients: number) => `${String(clients)} waiting for a yes`,
  tries: (many: number, hours: string) => `Up to ${counted(many, "try", "tries")}, ${hours}`,
  fromTo: (from: string, to: string) => `${from} to ${to}`,
  /** A call whose own hours the call hours in Settings leave out. */
  outsideHours: "outside call hours",
  rightAfter: "Right after, even if they reply",
  unlessReply: "Right after, unless they reply",
  open: (path: string) => `Open: ${path}`,
  fold: (path: string) => `Fold: ${path}`,
  openAll: "Open every path",
  foldAll: "Fold paths",
  zoomOut: "Zoom out",
  zoomIn: "Zoom in",
  zoom: (percent: number) => `${String(percent)}%`,
  fit: "Fit",
  map: "Map of the flow",
  missing: "No flow at this link.",
  find: "Find a flow",
  unreadable: "Its steps couldn’t be read.",
  /** The sign-in code's words are WhatsApp's own, the same in every app. */
  code: "402916 is your verification code.",
};
