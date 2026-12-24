// Tasks: every queue ops work through, a payment link's state, and the alerts that need a hand.

import { quantity } from "@maneman/web-kit/figures";
import type { components } from "../api-schema.ts";
import type { LinkState } from "../tasks/payment-link.ts";
import { ASKED_NOT, changed, FAILED, NOT_PERMITTED, OFFLINE, RAZORPAY_DOWN, UNCONFIRMED } from "./common.ts";
import { DEPARTMENT_NAMES } from "./shell.ts";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { PATCH_NAMES, type PatchKind } from "@rules/config/patch-kinds.ts";

/** A task group as the API names it, from the generated schema, which the Worker-typed tests can read too. */
type Group = components["schemas"]["Tasks"]["groups"][number]["group"];

/** Why a payment is to be refunded, beside its amount. */
const REFUND_WHY: Readonly<Record<string, string>> = {
  refund_failed: "refund failed",
  not_fitted: "not fitted: refund, or book the fit",
};

/** Where a payment link still owed stands, as the Tasks board says it. */
const PAYMENT_LINK_STATES: Readonly<Record<LinkState, string>> = {
  sent: "link sent",
  unsent: "link not sent",
  refused: "link refused by Razorpay",
  closed: "link closed unpaid",
};

/**
 * The section each task is decided in, and a way to its row
 * there. The board draws no way of acting on a task; the section itself
 * decides nothing.
 */
const DECIDE: Readonly<Partial<Record<Group, string>>> = {
  untold_move: "Open in Dispatch",
  move_unanswered: "Open in Dispatch",
  reschedule_request: "Move in Dispatch",
  unanswered_chat: "Answer in Messages",
  lead_chat: "Answer in Messages",
  lead_to_contact: "Open their follow-up",
  lead_follow_up: "Open their follow-up",
  patch_service_due: "Open their follow-up",
  asked_for_person: "Open their timeline",
  call_not_known: "Open their timeline",
  leave_conflict: "Move in Dispatch",
  unassigned_visit: "Assign in Dispatch",
  visit_not_begun: "Open in Dispatch",
  late_for_next_visit: "Open in Dispatch",
  visit_left_open: "Close in Dispatch",
  referral_review: "Decide in Referrals",
  no_show_decision: "Decide in Charges",
  no_show_dispute: "Decide in Charges",
  number_change: "Decide in Number changes",
  erasure_request: "Decide in Deletion requests",
  grievance: "Answer in Concerns",
  fit_guarantee_claim: "Open the chat",
  fit_details_missing: "Open their hair profile",
  custom_order_to_send: "Send in Purchasing",
  items_missing: "Settle in Technicians",
  kit_to_issue: "Issue in Technicians",
};

/** "Have Provider delete calls 7c…, 8d….", for each that has any: a call is its provider's name, then its ID there. */
function deleteCalls(calls: readonly string[]): string[] {
  const split = calls.map((call) => call.split(" "));
  return [...new Set(split.map(([provider = ""]) => provider))].map((provider) => {
    const ids = split.flatMap(([by, id]) => (by === provider ? id : []));
    return `Have ${provider.charAt(0).toUpperCase()}${provider.slice(1)} delete ${ids.length === 1 ? "call" : "calls"} ${ids.join(", ")}.`;
  });
}

/**
 * The Tasks queue. A task is not a record: it is a row in a queue the database
 * already keeps, read when ops look (src/policy/tasks.ts). The board draws four
 * groups, of which two have something behind them; the others here are queues
 * it does not draw (docs/open-points.md, item 61).
 */
export const tasks = {
  title: "Tasks",
  // Not drawn: the list's heading, the tasks open, as the page's bar already says "Tasks".
  /** The head's count, in oxblood, as the board writes "4 overdue". */
  openCount: (count: number) => keptWhole(`${quantity(count)} open`),
  /** Beside the title, as the redesign writes it: "176 open, 142 overdue", and the alerts after, "· 3 alerts". */
  openWithAlerts: (count: number, overdue: number, alerts: number) => {
    const open = overdue === 0 ? `${quantity(count)} open` : `${quantity(count)} open, ${quantity(overdue)} overdue`;
    return alerts === 0 ? open : `${open} · ${quantity(alerts)} ${alerts === 1 ? "alert" : "alerts"}`;
  },
  overdue: (count: number) => keptWhole(`${quantity(count)} overdue`),
  /** The head's count as a screen reader names it, with what it does. */
  overdueJump: (count: number) => keptWhole(`${quantity(count)} overdue, go to the first`),
  /** Each department's section, named as the navigation names it. */
  departments: DEPARTMENT_NAMES,
  /** The bar over the board: all, a person's own, nobody's or overdue; one kind; or whom a task is about. */
  filters: {
    label: "Narrow the tasks",
    search: "Find by name or number",
    kind: "Kind",
    allKinds: "Kind: All",
    /** The four views, each with how many it shows, in the words the console already gives each. */
    views: { all: "All", mine: "Mine", nobody: "Unassigned", overdue: "Overdue" },
  },
  /** The table's columns, as the redesign heads them, and the task's details' terms. */
  columns: { what: "Task", who: "Who", due: "Due", owner: "Assigned" },
  /** In a task's detail, who it is about: a client, or a technician for their leave or kit. */
  about: {
    client: "Client",
    technician: "Technician",
    customOrder: "Custom order",
    hairPatch: "Hair patch",
    visit: "Visit",
    why: "Why",
    refundFailed: "Refund failed",
    sentSince: "Sent since",
    leftToSend: "Left to send",
  },
  /** Beneath a form's title: "Manoj Iyer, Rs. 2,000 not sent", or whom and which task. */
  formSub: (subject: string, what: string) => keptWhole(`${subject}, ${what}`),
  notSent: (amount: string) => `${amount} not sent`,
  /** Why a technician asked for items: "Used extra: two long refits this week". */
  itemsAsked: {
    reasons: {
      used_extra: "Used extra",
      running_low: "Running low",
      spilled_or_broken: "Spilled or broken",
      other: "Other",
    },
    why: (reason: string | null, note: string | null): string | null =>
      reason === null || note === null ? (reason ?? note) : `${reason}: ${note}`,
  },
  /** Each group, lettered in small caps as the board letters its own two. */
  groups: {
    // A group the board does not draw (docs/decisions/0069-dispatch-under-concurrency.md).
    untold_move: "Call about a move",
    // Not drawn: a move to another day the client has not answered (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md).
    move_unanswered: "Move not answered",
    // A group the board does not draw (docs/decisions/0249-schedule-kit-and-me.md).
    reschedule_request: "Technician asks to move",
    visit_not_begun: "Technician not arrived",
    late_for_next_visit: "May be late for the next visit",
    visit_left_open: "Visit left open",
    unassigned_visit: "No technician",
    // Not drawn: a client wearing a recalled piece (docs/decisions/0187-recalls.md).
    recall_call: "Recall call",
    // Not drawn: a chat past its reply-by time (docs/decisions/0132-the-reply-clock.md).
    unanswered_chat: "Unanswered chat",
    // Not drawn: a message WhatsApp refused (docs/decisions/0276-a-message-whatsapp-refuses.md).
    message_undelivered: "Message not delivered",
    asked_for_person: "Asked for a person",
    call_not_known: "Call not confirmed",
    call_this_number: "Call this number?",
    erasure_follow_up: "Erased: finish by hand",
    // Not drawn: a matter Care sent to the city (docs/decisions/0135-city-matters.md).
    city_matter: "City matter",
    // Not drawn: a remedy above the limit, for a manager (docs/decisions/0143-remedies.md).
    remedy_approval: "Remedy to approve",
    // Two groups the board does not draw (docs/decisions/0074-hand-offs-and-messages.md).
    leave_conflict: "Visit on a day off",
    leave_request: "Leave asked for",
    address_to_confirm: "Address to confirm",
    fit_details_missing: "Hair details missing",
    lead_to_contact: "New lead to contact",
    lead_follow_up: "Follow-up due",
    lead_chat: "Lead to answer",
    consultation_request: "Demo request",
    // A group the board does not draw (docs/decisions/0086-the-next-visit-is-offered.md).
    first_fit_to_book: "First fit to book",
    patch_ending: "Hair patch ending soon",
    patch_service_due: "Hair patch service due",
    heard_from_missing: "How they heard of us",
    replacement_order: "Replacement order",
    made_to_order_ask: "Made to order",
    custom_order_to_send: "Custom order to send",
    custom_piece_to_fit: "Custom fit to book",
    stock_at_risk: "Stock at risk",
    at_risk_client: "At-risk client",
    // A group the board does not draw.
    partial_visit: "Partly done visit",
    // A group the board does not draw (docs/decisions/0222-consumables-short-of-expected.md).
    consumables_short: "Consumables short",
    // A group the board does not draw (docs/decisions/0254-client-signs-off-the-fit.md).
    fit_unsigned: "Fit closed without sign-off",
    // A group the board does not draw (docs/decisions/0256-fit-guarantee-setting.md).
    fit_guarantee_claim: "Fit guarantee claim",
    // A group the board does not draw (docs/decisions/0260-ratings.md).
    low_rating: "Low rating",
    // Three groups the board does not draw (docs/decisions/0378-tools-and-kits.md).
    kit_request: "Item request",
    items_missing: "Items missing",
    kit_to_issue: "Kit to issue",
    referral_review: "Referral review",
    no_show_decision: "No-show decision",
    // A group the Tasks design does not draw; the Payments design letters the card "Disputed charge".
    no_show_dispute: "Disputed charge",
    number_change: "Number change",
    erasure_request: "Deletion request",
    // A group the board does not draw (docs/decisions/0072-ops-clients-and-queues.md).
    grievance: "Concern",
    // Two groups the board does not draw (docs/decisions/0067-alerts-and-silent-failures.md).
    draft_invoice: "Draft invoice",
    // A group the board does not draw (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md).
    payment_owed: "Payment owed",
    // A visit paid by UPI at the visit, to record once the money is in the account (ADR 0209).
    upi_due: "UPI to record",
    // A group the board does not draw: money owed back that no refund has reached.
    payment_to_refund: "Payment to refund",
    // A task ops wrote themselves, by the department it is for (docs/decisions/0302-tasks-written-by-hand.md).
    staff_task_operations: `Task for ${DEPARTMENT_NAMES.operations}`,
    staff_task_customer_care: `Task for ${DEPARTMENT_NAMES.customer_care}`,
    staff_task_finance: `Task for ${DEPARTMENT_NAMES.finance}`,
    staff_task_growth: `Task for ${DEPARTMENT_NAMES.growth}`,
    staff_task_admin: `Task for ${DEPARTMENT_NAMES.admin}`,
  } satisfies Readonly<Record<Group, string>>,
  /** Why a kind waits, under its name on Today's Needs you. */
  why: {
    untold_move: "Moved, and the client not told",
    move_unanswered: "Moved to another day, not yet answered",
    reschedule_request: "A technician asked to move a visit",
    visit_not_begun: "Past its start, no check-in",
    late_for_next_visit: "An add-on runs into the next visit",
    visit_left_open: "Started, never closed",
    unassigned_visit: "Booked with no technician",
    recall_call: "Wearing a recalled hair patch",
    unanswered_chat: "Past its reply-by time",
    message_undelivered: "WhatsApp refused a message",
    asked_for_person: "Asked our assistant for a person",
    call_not_known: "We don’t know how our assistant’s call went",
    call_this_number: "Number not\u00a0proved",
    erasure_follow_up: "Erased here, still to finish by hand",
    city_matter: "Sent to the city by Care",
    remedy_approval: "Over the Care limit",
    leave_conflict: "A visit on a technician’s leave",
    leave_request: "A technician asked for leave",
    address_to_confirm: "Before it unlocks for the technician",
    fit_details_missing: "Paid for a fit, no hair patch can be matched",
    lead_to_contact: "Left their details, not called yet",
    lead_follow_up: "To be contacted today",
    lead_chat: "A lead past their reply-by time",
    consultation_request: "Asked for a demo, none booked",
    first_fit_to_book: "Demo done, no first fit booked",
    patch_ending: "Another’s hair patch, near its end",
    patch_service_due: "Another’s hair patch, past its service due date, none booked",
    heard_from_missing: "After a demo",
    replacement_order: "Order before the replace-by date",
    made_to_order_ask: "Asked for a made-to-order hair patch",
    custom_order_to_send: "Paid, not yet ordered",
    custom_piece_to_fit: "The hair patch is in, its fit not booked",
    stock_at_risk: "A visit to come short of stock",
    at_risk_client: "Past the service due date, none booked",
    partial_visit: "A visit left partly done",
    consumables_short: "Fewer consumables than expected",
    fit_unsigned: "Closed without the client’s sign-off",
    fit_guarantee_claim: "A claim under the fit guarantee",
    low_rating: "A visit rated low",
    kit_request: "A technician asked for items",
    items_missing: "Not received, or not found",
    kit_to_issue: "A technician with no kit yet",
    referral_review: "A referral held to look at",
    no_show_decision: "Charge or waive a no-show",
    no_show_dispute: "A client disputes a charge",
    number_change: "A client asked to change their number",
    erasure_request: "A client asked to be deleted",
    grievance: "A client raised a concern",
    draft_invoice: "An invoice still a draft in Books",
    payment_owed: "A visit not yet paid for",
    upi_due: "Paid by UPI at the visit",
    payment_to_refund: "Owed back, no refund yet",
    staff_task_operations: "Written by the team",
    staff_task_customer_care: "Written by the team",
    staff_task_finance: "Written by the team",
    staff_task_growth: "Written by the team",
    staff_task_admin: "Written by the team",
  } satisfies Readonly<Record<Group, string>>,
  /** A task written by hand on Tasks, and one marked done. */
  write: {
    open: "New task",
    title: "New task",
    what: "What needs doing",
    department: "For",
    client: "Client",
    noClient: "No client",
    city: "City",
    chooseCity: "Choose a city",
    chosen: (name: string, mobile: string) => keptWhole(`${name}, ${mobile}`),
    change: "Change",
    day: "Due on",
    time: "At",
    owner: "Assign to",
    nobody: "Nobody yet",
    me: "Me",
    add: "Add task",
    adding: "Adding…",
    added: "Task added.",
    done: "Mark done",
    doneLabel: (what: string) => keptWhole(`Mark done: ${what}`),
    errors: {
      what: "Say what needs doing.",
      due: "Choose a time from now on.",
      owner: "Choose someone in that department who uses the console.",
      client: "Choose a client in your cities.",
      city: "Choose a city.",
      not_found: changed("This task is done or gone."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** A task snoozed until the next morning (docs/decisions/0303-snoozing-a-task.md), and the tab that lists them. */
  snooze: {
    button: "Snooze",
    done: (when: string) => keptWhole(`Snoozed until ${when}.`),
    title: "Snoozed",
    none: "Nothing snoozed.",
    /** The tab's columns: when it comes back by itself, and who snoozed it. */
    back: "Back",
    by: "Snoozed by",
    you: "You",
    today: "Today",
    tomorrow: "Tomorrow",
    unsnooze: "Unsnooze",
    /** A row's button, read with what and whom: "Unsnooze: Follow-up call, Karan Bhatia". */
    backLabel: (what: string, who: string) => keptWhole(`Unsnooze: ${what}, ${who}`),
    woken: "Back on the list.",
    errors: {
      not_found: changed("This task is done or gone."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The tasks that left the board, on a tab of their own: how each left, who cleared it and when. */
  done: {
    title: "Done",
    none: "Nothing left the board in these days.",
    /** Nothing of those that left is of the kind, way out or person chosen. */
    noMatch: "Nothing in Done matches.",
    more: (cap: number) => keptWhole(`Showing the latest ${String(cap)}. Choose fewer days to see the rest.`),
    how: "How",
    by: "By",
    when: "When",
    opened: "Opened",
    left: "Left",
    allTasks: "All tasks",
    anyHow: "Any way",
    everyone: "Everyone",
    hows: {
      closed: "Closed by hand",
      done: "Done",
      call_logged: "Call logged",
      chat_replied: "Chat replied",
      wrote_back: "They wrote back",
      visit_booked: "Visit booked",
      visit_done: "Visit done",
      marked_lost: "Marked lost",
      follow_up_moved: "Follow-up moved",
      payment_recorded: "Payment recorded",
      lapsed: "Lapsed",
      erased: "Erased",
      other: "Other change",
    } satisfies Record<components["schemas"]["DoneTask"]["how"] & string, string>,
    /** Closed by hand, with why: "Closed by hand: Wrong number". */
    closed: (why: string) => `Closed by hand: ${why}`,
  },
  /** When a kind's first task is due, on its pill. */
  due: { overdue: "Overdue", today: "Today", week: "This week", later: "Later" },
  /** The first line of a no-show whose client has since been erased: the visit, which is all that is left. */
  visit: (date: string) => keptWhole(`Visit of ${date}`),
  /** A client since erased: a disputed charge's on the board, and any task's in Done. */
  disputeErased: "Erased client",
  /** A queue whose row has lost the client it was about. */
  unknown: "Client unknown",
  /** The client's page, which the board draws no way to. */
  open: (name: string) => keptWhole(`Open ${name}`),
  decide: DECIDE,
  /** A group longer than the board lists: its count is all of them. */
  shown: (shown: number, count: number) => keptWhole(`Longest ${quantity(shown)} of ${quantity(count)}.`),
  /** A card's way to its drawer, with everything else done on the task. */
  details: "Details",
  /** A group shows its five longest waits until ops ask for the rest. */
  more: (count: number) => keptWhole(`Show ${quantity(count)} more`),
  fewer: "Show fewer",
  /** What a consultation asked for, a first fit to book and a replacement due are done with. */
  book: "Book a visit",
  /** A first fit or replacement left partly done, booked again at no charge. */
  bookFree: "Book again, free",
  /** A move the client has not heard of, settled from its row. */
  call: {
    call: (mobile: string) => keptWhole(`Call ${mobile}`),
    told: "Told by phone",
    recording: "Recording…",
    failed: FAILED,
  },
  /** More were waiting than one look reads. */
  truncated: "Counts may be incomplete.",
  /** Tasks past the lapse days set in Settings, left off the board until asked for. */
  lapsed: (count: number) => keptWhole(`${quantity(count)} lapsed ${count === 1 ? "task is" : "tasks are"} left out.`),
  showLapsed: "Show them",
  hideLapsed: "Leave them out",
  /** The second line, one per group: the one fact the group turns on. */
  subs: {
    /**
     * "Moved to Wed 23 Sep, 9 am; has not agreed to WhatsApp": ops call, then say so on the row. A
     * reason the API does not name says only that the client was not told.
     */
    untold_move: {
      no_consent: (when: string) => keptWhole(`Moved to ${when} · not opted in to WhatsApp`),
      not_sent: (when: string) => keptWhole(`Moved to ${when} · WhatsApp failed`),
    },
    /**
     * "Asked to move to Wed 23 Sep, morning": call the client. One that ran out says so; withdraw it on the board, or
     * move the visit there with the client's word.
     */
    move_unanswered: {
      open: (when: string) => keptWhole(`Asked to move to ${when}`),
      ranOut: (when: string) => keptWhole(`Asked to move to ${when} · expired`),
    },
    /** "Wed 23 Sep, 10:30 am · Client asked · Imran Qureshi": call the client, then move it on the dispatch board. */
    reschedule_request: (when: string, reason: string, technician: string) =>
      keptWhole(`${when} · ${reason} · ${technician}`),
    rescheduleReasons: {
      client_asked: "Client asked to move",
      running_late: "Running late",
      kit_problem: "Kit problem",
    },
    /** "Bonding glue 1 bottle, Solvent 1 bottle": what they asked for, or are missing; whose heads the row. */
    items: (items: readonly { readonly name: string; readonly amount: string }[]) =>
      items.map(({ name, amount }) => `${name} ${keptWhole(amount)}`).join(", "),
    kit_to_issue: "No kit yet",
    /** "Wed 23 Sep, 10:30 am, and Sameer is away": move it on the dispatch board, or take the leave back. */
    leave_conflict: (when: string, technician: string) => keptWhole(`${when} · ${technician} is away`),
    /** "Sat 26 Sep to Mon 28 Sep · Sister's wedding" */
    leave_request: (days: string, note: string | null) => keptWhole(note === null ? days : `${days} · ${note}`),
    /**
     * "Visit Tue 22 Sep, 10 am; no address yet". The client saves one in the app, whose Home asks for it,
     * or gives it to ops on the phone, who record it on their page; the task goes when either does (ADR 0092).
     */
    address_to_confirm: (when: string) => keptWhole(`Visit ${when} · no address`),
    /** "First fit Sat 19 Dec, 9:00 am · size, density": what of their hair profile is blank. */
    fit_details_missing: (visit: string, when: string, missing: readonly ("size" | "colour" | "density")[]) =>
      keptWhole(`${visit} ${when} · ${missing.join(", ")}`),
    /** "Demo done Tue 22 Sep · not asked": kept on the client's page, under How they found us. */
    heard_from_missing: (consulted: string) => keptWhole(`Demo done ${consulted} · not asked`),
    /** "Asked for 23 Sep 2026, morning": the day nobody could book for them, self-serve booking being off. */
    consultation_request: (day: string, when: string) => keptWhole(`Asked for ${day}, ${when}`),
    /**
     * "+ demo and fit in one visit", after the day and window asked for: book it from the row,
     * paid for once the client is fitted.
     */
    withOneVisit: "+ demo and fit together",
    /**
     * ", code WEDDNG25", after the one visit: the discount code the client gave on the form, which the
     * booking from the row starts with (docs/decisions/0108-discount-codes.md).
     */
    withCode: (code: string) => keptWhole(`, code ${code}`),
    /**
     * "+ first fit, afternoon", after the consultation asked for: the site's form asked for the fit
     * too, which the client books and pays for in the app once the consultation is done.
     */
    withFirstFit: (when: string | null) =>
      keptWhole(when === null ? "+ first fit" : `+ first fit, ${when.toLowerCase()}`),
    /**
     * "Demo Thu 10 Sep, morning · not fitted · picked Mane Man Natural". The window is the consultation's,
     * which the fit is booked in from the row; none where a fit cannot start in it. The product is the one the client
     * picked on Options, where they did. The task goes when the client books.
     */
    first_fit_to_book: (consulted: string, when: string | null, picked: string | null) => {
      const visit = when === null ? `Demo ${consulted}` : `Demo ${consulted}, ${when.toLowerCase()}`;
      return keptWhole(picked === null ? `${visit} · not fitted` : `${visit} · not fitted · picked ${picked}`);
    },
    /** "Service visit · Tue 22 Sep, 9:00 am · no technician": send someone from the board. */
    unassigned_visit: (visit: string, when: string) => keptWhole(`${visit} · ${when} · no technician`),
    /** "MM-ESS-0000041-R · recalled, replacement free": call them to book it. */
    recall_call: (pieces: string) => keptWhole(`${pieces} · recalled, replacement free`),
    /** "Service visit 11:00 am · Imran", or the start alone where no technician is named. */
    visit_not_begun: (visit: string, technician: string) =>
      keptWhole([visit, technician].filter((part) => part !== "").join(" · ")),
    /** "Service visit 11:30 am · Imran Qureshi may be 20 min late": tell the next client. */
    late_for_next_visit: (visit: string, technician: string, minutes: number) =>
      keptWhole(
        `${visit} · ${technician === "" ? "Their technician" : technician} may be ${minutes > 0 ? `${String(minutes)} min ` : ""}late`,
      ),
    /** "Tue 22 Sep · nobody came", or "· not closed" for one begun: give the client a new time, or close it. */
    visit_left_open: (when: string, begun: boolean) => keptWhole(`${when} · ${begun ? "not closed" : "nobody came"}`),
    /** "Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density · none in their city", or the profile that matches none yet. */
    stock_at_risk: (hairSystem: string) =>
      keptWhole(hairSystem === "" ? "No hair patch matched to their profile" : `${hairSystem} · none in their city`),
    /** "Active, ends Jan 2027" */
    patch_ending: (kind: PatchKind, ends: string) => `${PATCH_NAMES[kind]}, ${keptWhole(`replace due ${ends}`)}`,
    /** "Last serviced 3 Nov · due 3 Dec", as another place last serviced it. */
    patch_service_due: (last: string, due: string) => keptWhole(`Last serviced ${last} · due ${due}`),
    /**
     * "9 weeks since the last visit · due Sat 19 Sep", as the Tasks design writes "9 weeks since service": the day the next
     * service fell due, from the cadence ops set. The task goes when the client books.
     */
    at_risk_client: (weeks: number, due: string) =>
      keptWhole(`${String(weeks)} ${weeks === 1 ? "week" : "weeks"} since last visit · due ${due}`),
    /**
     * "MM-ESS-4417-C · order by 1 Feb 2028, replace by 1 Mar 2028": the task falls due, and counts overdue, from the
     * day the order must go in, the supplier's lead time before the piece is due.
     */
    replacement_order: (piece: string | null, orderBy: string, due: string) =>
      keptWhole(`${piece === null ? "Order" : `${piece} · order`} by ${orderBy}, replace by ${due}`),
    /** "Mane Man Essential · Replacement": the hair system to order in the client's size, and the visit it is for. */
    made_to_order_ask: (hairSystem: string | null, visit: string) =>
      keptWhole(hairSystem === null ? visit : `${hairSystem} · ${visit}`),
    /** "CU-0042 · PO-0042 to approve and send": the client has paid; the order goes to the supplier. */
    custom_order_to_send: (order: string | null, purchaseOrder: string, approved: boolean) =>
      keptWhole(
        `${order === null ? "" : `${order} · `}${purchaseOrder} ${approved ? "approved, to send" : "to approve and send"}`,
      ),
    /** "CU-0042 · at National warehouse": the piece has arrived; book the fit it is for. */
    custom_piece_to_fit: (order: string | null, heldAt: string) =>
      keptWhole(order === null ? `At ${heldAt}` : `${order} · at ${heldAt}`),
    /**
     * "The piece was not ready · 20 Sep": book the visit that finishes it. The reason is in the
     * words the job sheet gives it, which ops set in Settings (docs/decisions/0087-consumables-and-stock.md).
     */
    partial_visit: (reason: string, date: string, ask: string | null) =>
      keptWhole(ask === null ? `${reason} · ${date}` : `${reason} · ${date} · ${ask}`),
    /** In the place of how it might be finished, or last on a row that stays all the same, where they asked so. */
    askedNot: ASKED_NOT,
    /** How the technician suggested finishing it, from the visit's close (docs/decisions/0246-closed-and-sent-back.md). */
    finishAsks: {
      tomorrow_morning: "Technician suggests tomorrow morning",
      tomorrow_evening: "Technician suggests tomorrow evening",
      ops_call: "Technician asks ops to call the client",
    },
    /** "Ran out · Imran · Tape strips 2 of 5, Glue 0 of 10 ml", or "Nothing used" where nothing was recorded. */
    consumables_short: (reason: string, technician: string, short: string) =>
      keptWhole(`${reason} · ${technician} · ${short}`),
    /** "Client in a hurry · Imran", after "Flagged first: “The left edge lifts”" where the client flagged before. */
    fit_unsigned: (reason: string, technician: string, flag: string | null) =>
      keptWhole([...(flag === null ? [] : [`Flagged first: “${flag}”`]), reason, technician].join(" · ")),
    /** "2 of 5 stars · service visit Mon 14 Sep · Imran". */
    low_rating: (stars: number, visit: string, technician: string) =>
      keptWhole([`${String(stars)} of 5 stars`, visit, technician].filter((part) => part !== "").join(" · ")),
    /** "MM-ISS-0032 · fitted Mon 14 Sep · signed off · 2 photos". */
    fit_guarantee_claim: (reference: string, fittedOn: string, signOff: string, photos: number) =>
      keptWhole(
        [
          reference,
          `fitted ${fittedOn}`,
          signOff,
          ...(photos === 0 ? [] : [photos === 1 ? "1 photo" : `${String(photos)} photos`]),
        ].join(" · "),
      ),
    /** Where the fit's sign-off stood when the claim came. */
    signOffs: {
      asked: "sign-off asked",
      signed: "signed off",
      flagged: "flagged at sign-off",
      declined: "sign-off declined",
      none: "no sign-off",
    },
    shortLine: (name: string, used: number, expected: number) =>
      keptWhole(`${name} ${String(used)} of ${String(expected)}`),
    nothingUsed: "Nothing used",
    shortReasons: {
      client_supplies: "Client’s own supplies",
      ran_out: "Ran out",
      not_needed: "Not needed",
      other: "Other",
    },
    /** A visit closed partial with no reason from the technician. */
    noReason: "No reason given",
    // "Can't fit today" in the technician app: no piece of the client's spec to fit.
    noPiece: "No hair patch to fit",
    /** A fit closed with "Can't fit today", with the technician's reason (docs/decisions/0270-the-design-checks-api-side.md). */
    notFitted: (reason: string) => keptWhole(`Not fitted · ${reason}`),
    no_show_decision: (technician: string) => keptWhole(`${technician} came by`),
    /** "Disputes the charge that kept Rs. 1,234", or the free service visit it spent. */
    no_show_dispute: (took: string) => keptWhole(`Disputes a charge: ${took}`),
    disputedCredit: "a free service visit",
    /** "Waiting since 21 Sep, 9:12 pm": the client's last message, unanswered past its reply-by time. */
    unanswered_chat: (since: string) => keptWhole(`Waiting since ${since}`),
    /** "Left their details today, 4:05 pm": nobody has called them yet. */
    lead_to_contact: (since: string) => keptWhole(`Left their details ${since}`),
    /** "To contact today, 11:00 am", or "Try again Mon 15 Mar · The price" for one lost until then. */
    lead_follow_up: (when: string, again: { readonly wasLost: string | null } | null) =>
      again === null ? keptWhole(`To contact ${when}`) : dotted(keptWhole(`Try again ${when}`), again.wasLost),
    /** "Delete lead 6105… (D1 Person ID 1f2e…) in Zoho, then empty it from the recycle bin." */
    erasure_follow_up: (lead: string | null, person: string, calls: readonly string[]) =>
      [
        lead === null
          ? `Search Zoho for D1 Person ID ${person}. Delete what you find, then empty it from the recycle bin.`
          : `Delete lead ${lead} (D1 Person ID ${person}) in Zoho, then empty it from the recycle bin.`,
        ...deleteCalls(calls),
      ].join(" "),
    asked_for_person: "On a call from our assistant",
    call_not_known: "We don’t know how our assistant’s call went",
    /** After its flow and step: "New lead, First call · Not proved · Meta Ads". */
    call_this_number: (channel: string) => `Not\u00a0proved · ${channel}`,
    /** "Visit cancelled · WhatsApp refused it (131049)". */
    message_undelivered: (kind: string, code: string | null) =>
      keptWhole(`${kind} · WhatsApp refused it${code === null ? "" : ` (${code})`}`),
    /** Care's note to the city team, as they wrote it. */
    city_matter: (note: string) => note,
    /** "2 free service visits · Technician late": the visits, and why Care gave them. */
    remedy_approval: (visits: number, why: string | null) =>
      keptWhole(
        `${String(visits)} free service ${visits === 1 ? "visit" : "visits"}${why === null ? "" : ` · ${why}`}`,
      ),
    number_change: "Both numbers verified",
    erasure_request: "Requested in the app",
    // A concern about their data, which the app promises an answer to within 30 days.
    grievance: "Raised in the app",
    // The client cannot open the invoice until somebody sends it in Books.
    draft_invoice: (visit: string) => keptWhole(`Visit of ${visit} · draft in Books`),
    /**
     * "Mane Man Natural, Rs. 12,345; link sent": a one visit's client was fitted and has not paid. A
     * link not sent yet is asked of Razorpay again by the cron; one Razorpay refused, or closed unpaid, is sent again
     * from the row or from Razorpay's dashboard.
     */
    payment_owed: (product: string, amount: string, link: LinkState) =>
      keptWhole(`${product}, ${amount} · ${PAYMENT_LINK_STATES[link]}`),
    /** "Service visit, Wed 23 Sep · Rs. 2,200 by UPI": record it once it is in the account. */
    upi_due: (visit: string, when: string, amount: string) => keptWhole(`${visit}, ${when} · ${amount} by UPI`),
    /**
     * "Rs. 1,234 to refund on pay_Q1x · refund failed": refunded from Razorpay's dashboard; or a fit paid for before
     * it started and booked for later, refunded or kept against that fit.
     */
    payment_to_refund: (amount: string, payment: string, why: string) =>
      keptWhole(`${amount} to refund on ${payment} · ${REFUND_WHY[why] ?? "refund refused"}`),
    /** "Rs. 2,000 of Rs. 5,000 left to refund on pay_Q1x": a refund failed, and some of it was sent since. */
    refundLeft: (left: string, failed: string, payment: string) =>
      keptWhole(`${left} of ${failed} left to refund on ${payment}`),
    // A held grant whose fraud signals were not recorded.
    unknown: "Held for review",
  },
  /** A technician's ask for leave, decided in its task's drawer; an approval records the leave. */
  leave: {
    days: (from: string, to: string) => keptWhole(`${from} to ${to}`),
    approve: "Approve",
    decline: "Decline",
    sending: "Saving…",
    errors: {
      not_permitted: NOT_PERMITTED,
      superseded: changed("Already decided."),
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /** A remedy past Care's limit, decided in its task's drawer. */
  remedy: {
    approve: "Approve",
    decline: "Decline",
    sending: "Saving…",
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("Already decided."),
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /**
   * Whose each task is. The board writes each owner in ops by their first name,
   * "Priya", in its own column; our words: it draws no way to take a task, give it to someone or hand it back.
   */
  owner: {
    /** For a screen reader, before the column's name: "Owner: Priya". */
    label: "Owner: ",
    nobody: "unassigned",
    take: "Take",
    handBack: "Hand back",
    give: "Assign…",
    /** The drawer's title. */
    title: "Assign task",
    giveTo: "Assign to",
    /** The choice in the list that hands someone else's task back. */
    giveNobody: "No one",
    you: (email: string) => keptWhole(`${email} (you)`),
    save: "Assign",
    saving: "Saving…",
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("Already handled."),
      invalid_request: "That person hasn’t used the console recently.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** Tasks chosen on the board and changed together, each change its own as one row's is (./BulkActions.tsx). */
  bulk: {
    /** A row's box, read with what and whom: "Choose Replacement order · Rohit Malhotra". */
    choose: (what: string, subject: string) => keptWhole(`Choose ${what} · ${subject}`),
    take: (count: number) => keptWhole(`Take ${String(count)}`),
    assignTo: "Assign to",
    close: (count: number) => keptWhole(`Close ${String(count)}`),
    /** After: how many changed; with some not, how many, and why, as the first refused row's own words say. */
    done: (done: number) => keptWhole(`${String(done)} done.`),
    partly: (done: number, failed: number, why: string) =>
      keptWhole(`${String(done)} done, ${String(failed)} not changed. ${why}`),
    /** What Close waits for. */
    whyFirst: "Say why first.",
  },
  /**
   * A visit left partly done closed without a follow-up, with why
   *.
   */
  close: {
    open: "Close without follow-up",
    label: "Why no follow-up is needed",
    /** A City matter closes once the city has dealt with it. */
    cityMatter: { open: "Mark done", label: "What was done" },
    /** An at-risk client closes with what came of the call. */
    atRisk: { open: "Close", label: "What came of the call" },
    /** A patch ending soon closes once Care have called, with what came of it. */
    patchEnding: { open: "Called", label: "What came of the call" },
    /** Consumables short close once checked against the kit. */
    consumablesShort: { open: "Checked", label: "What the kit showed" },
    /** A fit closed without sign-off closes once Care have called the client. */
    fitUnsigned: { open: "Called", label: "What the client said" },
    /** An erasure's Zoho leftovers close once deleted and gone from the recycle bin, with no words kept. */
    erasureFollowUp: { open: "Done", label: "Done" },
    /** A message not delivered closes once Care have told the client another way, with how. */
    messageUndelivered: { open: "Told", label: "How the client was told" },
    /** A fit guarantee claim closes with what was done: a refit, or a refund. */
    guaranteeClaim: { open: "Done", label: "What was done" },
    /** A low rating closes once Care have called, with what the client said. */
    lowRating: { open: "Called", label: "What the client said" },
    /** A technician's ask to move a visit closes with what was agreed with the client. */
    reschedule: { open: "Close", label: "What was agreed" },
    /** A hair system made to order closes once it is ordered, paid for and the fitting booked with the client. */
    madeToOrder: { open: "Ordered", label: "What was ordered and booked" },
    /** What a failed refund still has to send closes for less, or for a reason in Finance's own words. */
    refundLeft: {
      open: "Close",
      label: "Why",
      choose: "Choose",
      agreed: "Agreed for less",
      other: "Other",
      ownWords: "In your words",
      errors: {
        not_permitted: NOT_PERMITTED,
        not_found: changed("Already refunded or closed."),
        terms_changed: changed("What’s left to send has changed."),
        invalid_request: "Give a reason.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    confirm: "Close task",
    closing: "Closing…",
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("Already booked or closed."),
      invalid_request: "Give a reason.",
      failure_reason: changed("That reason is no longer listed, or no hair patch of the fit is on record."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** A visit paid by UPI at the visit, recorded from its row. */
  upi: {
    open: "Record UPI",
    title: "Record UPI payment",
    sub: (visit: string, amount: string) => keptWhole(`${visit} · ${amount}`),
    utr: "UPI reference (UTR)",
    record: "Record",
    recording: "Recording…",
    errors: {
      invalid_request: "Enter the UTR as the bank shows it: letters and digits.",
      not_due: "This visit isn’t paid at the visit.",
      already_paid: "This visit’s payment is already recorded.",
      reference_used: "That UTR is already recorded against another payment.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /**
   * A one visit's payment link, copied to send by hand, or texted to the client again by Razorpay. No
   * board draws it.
   */
  link: {
    copy: "Copy link",
    copied: "Link copied",
    resend: "Send again",
    sending: "Sending…",
    outcomes: {
      resent: "Sent again.",
      sent: "Link created and sent.",
      not_texted: "Not sent: this is a test number.",
      paid: "Already paid.",
      refused: "Razorpay refused this link. Send one from the Razorpay dashboard.",
      closed: "This link has closed. Send one from the Razorpay dashboard.",
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("That link no longer exists."),
      unavailable: RAZORPAY_DOWN,
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /** The board draws twelve tasks and no empty list. */
  empty: "All clear.",
} as const;

/**
 * No board draws it. Tasks' "Needs a hand": the alerts ops were told of in the alert space, each until
 * somebody puts right what it was about. A few words name each kind; its message says what happened and what to do.
 */
export const needsAHand = {
  title: "Alerts",
  /** Tasks' views: the work people do, what of it is snoozed, and what the system needs a hand with, each counted. */
  views: {
    label: "Tasks, snoozed, done or alerts",
    snoozed: (count: number | null) => (count === null ? "Snoozed" : keptWhole(`Snoozed · ${String(count)}`)),
    done: "Done",
    tasks: (count: number | null) => (count === null ? "Tasks" : keptWhole(`Tasks · ${String(count)}`)),
    /** What is left of the count's room on the tab, two figures wide, unseen. */
    room: (count: number | null) =>
      count === null ? keptWhole(" · 00") : "0".repeat(Math.max(0, 2 - String(count).length)),
    alerts: (count: number | null) => (count === null ? "Alerts" : keptWhole(`Alerts · ${String(count)}`)),
  },
  /** A kind's alerts together: "Stock low · 7". */
  group: (title: string, count: number) => keptWhole(count === 1 ? title : `${title} · ${String(count)}`),
  kinds: {
    message_failed: "WhatsApp message failed",
    messages_unsent: "WhatsApp messages stuck for a day",
    crm_lead: "Lead didn’t reach the CRM",
    crm_erasure: "CRM record not cleared",
    crm_contact_update: "CRM lead not updated",
    contact_sync: "Contact change failed",
    deletion_waiting: "Deletion request nearly due",
    books_erasure: "Books erasure incomplete",
    crm_contact_erasure: "CRM contact erasure incomplete",
    cancel_refund_failed: "Refund failed",
    no_show_refund_failed: "Refund failed",
    refund_failed: "Refund failed",
    hold_refund_failed: "Refund failed",
    payment_refund: "Refund failed",
    custom_order_refund: "Refund failed",
    add_on_refund: "Refund failed",
    fit_refund: "Refund failed",
    refund_waiting: "Refund waiting over an hour",
    no_show_credit_not_back: "Free service visit not returned",
    payment_link: "Payment link not sent",
    payment_link_failed: "Payment link failed",
    invoice_draft: "Invoice still a draft",
    fit_undone: "Fit recorded, not charged",
    invoice_undecided: "No hair patch recorded",
    invoice_unpriced: "Visit has no price to invoice",
    invoice_untaxed: "Visit priced with no GST",
    invoice_refused: "Books refused an invoice",
    invoice_failed: "Invoice didn’t reach Books",
    books_unapplied: "Payment not matched to an invoice",
    razorpay_refund_unheard: "Refund seen before its payment",
    payout_fee: "Razorpay’s fee not read",
    ad_spend: "Ad spend not read",
    low_stock: "Stock low",
    technician_code_refused: "Technician login code refused",
    whatsapp_bridge: "WhatsApp disconnected",
    template_rows: "WhatsApp template needs fixing",
    login_codes_failing: "Login codes failing",
    cron_job: "Scheduled job failing",
  } as Readonly<Record<string, string | undefined>>,
  /** A refund Razorpay gave no answer to, which it may have made. */
  refundToCheck: "Refund to check",
  /** Books refusing or failing on a customer, a payment, its application or a refund. */
  books: "Books needs attention",
  /** Any other kind. */
  other: "Needs attention",
  /** "3 times since 21 Sep", or "Since 21 Sep" for one. */
  seen: (times: number, since: string) =>
    keptWhole(times === 1 ? `Since ${since}` : `${String(times)} times since ${since}`),
  open: "Open",
  sendAgain: "Send again",
  /** An alert's whole words, its IDs and vendor's answer among them, beneath the first sentence. */
  details: "Details",
  sending: "Sending…",
  done: "Mark done",
  closing: "Closing…",
  shown: (shown: number, count: number) => keptWhole(`Oldest ${String(shown)} of ${String(count)}.`),
  errors: {
    not_permitted: NOT_PERMITTED,
    not_found: changed("Already closed."),
    offline: OFFLINE,
    unknown: FAILED,
  },
} as const;
