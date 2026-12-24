// Settings: the rules, the services and their prices, discount codes, the consumables, the job sheet and staff.

import { amountOf, pluralOf, quantity } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { changed, FAILED, named, NOT_PERMITTED, OFFLINE, UNCONFIRMED, WAITING_FOR } from "./common.ts";
import { ITEM_KEPT } from "./item-kept.ts";
import { placePhrasing } from "./settings-shell.ts";
import { dispatch } from "./dispatch.ts";
import { supplierTabNames } from "./shell.ts";
import { tasks } from "./tasks.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { CONSUMABLE_BOUNDS } from "@rules/config/consumables.ts";
import { ADD_ON_MINUTES_BOUNDS, ADD_ON_NAME_MAX } from "@rules/policy/add-ons.ts";
import { SUPPLIER_BOUNDS } from "@rules/policy/suppliers.ts";
import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";

/** A unit's noun in the plural, its end left out of the groups: one of it is "1 visit", "1 hair patch". */
const PLURAL =
  /\b(visit|day|month|hour|minute|period|case|fit|write-off|metre|code|message|rating|time|call)s\b|\b(patch)es\b/;

/**
 * A rule's figure as a row reads it: rupees as the house writes an amount, a share with its sign, hours that make
 * whole days past a day as days, large counts grouped as India groups them, and one of a thing in the singular.
 */
function figureWords(value: number, unit: string): string {
  if (unit === "rupees") return rupees(value * 100);
  if (unit === "per cent") return `${quantity(value)}%`;
  if (unit.startsWith("% ")) return `${quantity(value)}${unit}`;
  if (unit === "hours" && value > 24 && value % 24 === 0) return `${quantity(value / 24)} days`;
  const noun = value === 1 ? unit.replace(PLURAL, "$1$2") : unit;
  return `${quantity(value)} ${noun}`;
}

/** A low level's label, in the item's unit once it has one: "Kit low at, ml (optional)". */
const lowAt = (place: string) => (unit: string) =>
  keptWhole(unit === "" ? `${place} low at (optional)` : `${place} low at, ${pluralOf(unit)} (optional)`);

const perSkuPrice = (sku: string, gst: boolean) => (gst ? `Price per ${sku} before GST` : `Price per ${sku}`);

/** Bytes as Cloudflare counts them, a thousand to the next: under a gigabyte in whole megabytes, else to one place. */
const size = (bytes: number): string =>
  keptWhole(bytes < 1e9 ? `${String(Math.round(bytes / 1e6))} MB` : `${String(Math.round(bytes / 1e8) / 10)} GB`);

/** What a code switched off leaves: "12 bookings keep", "1 booking keeps". */
const bookingsKeep = (uses: number) => `${quantity(uses)} ${uses === 1 ? "booking keeps" : "bookings keep"}`;

/** A window's parts after its first, in words. */
const PARTS: Readonly<Record<number, string>> = { 2: "second", 3: "third", 4: "fourth" };

/**
 * Settings: the business inputs ops set for themselves. The design draws this
 * section and letters nothing inside it (docs/decisions/0061-ops-editable-inputs.md,
 * docs/fidelity-method.md), so every line below is ours. Each field says its
 * bounds before it is typed, and a change is shown before it is made
 * (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).
 */
export const settings = {
  title: "Settings",
  find: "Find a setting",
  noneFound: "No setting matches.",
  /** What a search finds, above the page: each page, and each rule, by the group and page it is in. */
  matches: "Settings that match",
  clear: "Clear",
  /** The waits a flow holds, still found by the names they had here: what else finds each, and the step it opens. */
  inFlows: [
    { name: "Follow-ups after a fit", also: "Asked how it is", flow: "fit", step: "first_days" },
    { name: "Free visit reminders", also: "Free service visits run out", flow: "credits", step: "first_days" },
    { name: "Own hair patch nudge", also: "Another brand’s hair patch", flow: "own", step: "few_days" },
    { name: "Move proposals", also: "Move to another day", flow: "moves", step: "answer" },
    { name: "Reminder before a service is due", also: "Next visits", flow: "next", step: "before_due" },
  ],
  pageIn: (group: string) => keptWhole(`${group} page`),
  ruleIn: (group: string, page: string) => keptWhole(`${group}, ${page}`),
  /** On a phone, where the navigation is not drawn: the groups, a tab each. */
  groups: "Settings’ groups",
  /** The Console's meters: what each store holds of what it may, in the unit that reads best: "1.2 GB of 4 GB". */
  stores: { photos: "Photos and referral cards", database: "Database" },
  heldOf: (held: number, most: number) => keptWhole(`${size(held)} of ${size(most)}`),
  /** No board draws discount codes (docs/decisions/0108-discount-codes.md). */
  discountCodes: {
    title: "Discount codes",
    /** The page's two views: the codes, and every use of them. */
    shown: { label: "Show", codes: "Codes", uses: "Every use" },
    uses: {
      title: "Every use",
      narrow: "Find and narrow uses",
      find: "Client or code",
      code: "Code",
      allCodes: "All codes",
      columns: { date: "Date", code: "Code", client: "Client", visit: "Visit", discount: "Discount", by: "Applied by" },
      byClient: "Client app",
      byTechnician: "Technician",
      /** A booking not yet a visit, and a discount not yet priced. */
      notBooked: "Not booked yet",
      notPriced: "Not priced yet",
      none: "No uses yet.",
      noneFound: "No uses match.",
      older: "Show older",
      /** A phone's row: "FIRSTFIT300 · Fri 20 Nov · First fit". */
      line: (code: string, date: string, visit: string) => keptWhole(`${code} · ${date} · ${visit}`),
    },
    make: "Create codes",
    how: "Method",
    typed: "Type a code",
    generated: "Generate codes",
    code: "Code",
    count: "How many",
    takesOff: "Discount",
    percent: "Percentage",
    amount: "Amount",
    value: "Per cent",
    rupeesOff: "Amount off, Rs.",
    cap: "Cap, Rs. (optional)",
    /** Beneath the cap, greyed, for an amount off. */
    capOnlyPercent: "Only for a percentage.",
    covers: "Applies to",
    coverNames: {
      first_fit: "First fits, and demo-and-fit visits",
      service: "Service visits",
      replacement: "Replacements",
    },
    expires: "Last valid day (optional)",
    maxUses: "Total uses (optional)",
    /** Beneath it, greyed, for a batch. */
    maxUsesBatch: "Each generated code is used once.",
    oncePerClient: "Once per client",
    makeButton: "Make",
    /** What will be made, read beneath the boxes once they hold a code. */
    summary: "What will be made",
    /** One line of the summary: what each code takes off. */
    off: (what: string) => keptWhole(`${what} off before GST`),
    percentOff: (percent: number, cap: string | null) =>
      keptWhole(cap === null ? `${String(percent)}%` : `${String(percent)}% (max\u00a0${cap})`),
    covering: (kinds: string) => keptWhole(`On ${kinds}`),
    until: (day: string | null) => keptWhole(day === null ? "No end date" : `Ends ${day}`),
    usesLine: (uses: number | null, once: boolean) =>
      keptWhole(
        `${uses === null ? "Unlimited uses" : `${String(uses)} ${uses === 1 ? "use" : "uses"}`}${once ? ", once per client" : ""}`,
      ),
    oneTyped: (code: string) => keptWhole(`Code ${code}`),
    manyGenerated: (count: number) => keptWhole(`${String(count)} single-use codes`),
    oneGenerated: "One generated code",
    made: (codes: readonly string[]) => keptWhole(`Created ${codes.join(", ")}.`),
    close: "Close",
    /** Every code's figures together, above the table. */
    figures: {
      live: "Live codes",
      uses: "Uses",
      clients: "Clients",
      given: "Discount given",
      paid: "Revenue",
    },
    columns: {
      code: "Code",
      discount: "Discount",
      covers: "Applies to",
      ends: "Ends",
      uses: "Uses",
      clients: "Clients",
      given: "Given",
      paid: "Revenue",
      lastUsed: "Last used",
      offOn: "Switched off",
      state: "State",
    },
    states: { live: "Live", ended: "Ended", off: "Off" },
    /** The chips over the list: the codes a booking may take, those ended or switched off, or every one. */
    views: { label: "Show", live: "Live", done: "Ended or off", all: "All" },
    /** A chip whose view holds no code, as Packages says it. */
    noneShown: "None here.",
    /** After "Off" on one line; or on the line beneath it. */
    since: (day: string) => keptWhole(` since ${day}`),
    sinceDay: (day: string) => keptWhole(`Since ${day}`),
    coverShort: {
      first_fit: "First fit",
      service: "Service visit",
      replacement: "Replacement",
    },
    noEnd: "No end",
    ends: (day: string) => day,
    ended: (day: string) => keptWhole(`Ended ${day}`),
    narrow: "Filter codes",
    switchedOff: "Switched off.",
    deleted: "Deleted.",
    /** A code no booking has taken: its terms changed, its text kept. */
    change: "Change terms",
    changeTitle: (code: string) => keptWhole(`Change ${code}`),
    save: "Save",
    changed: "Terms changed.",
    /** Codes are found by how they begin, so "SPR" finds SPRTEST. */
    find: "Code starts with",
    findButton: "Find",
    showAll: "Show latest",
    none: "No codes yet.",
    noneFound: "No matching codes.",
    /** How far a code with a limit is used: "3 of 10". */
    usesOf: (uses: number, most: number) => keptWhole(`${String(uses)} of ${String(most)}`),
    /** Beneath the uses, where the last one's day has no column: "last 14 Sep". */
    last: (day: string) => keptWhole(`last ${day}`),
    /** A row's name, read as what pressing it does. */
    open: (code: string) => keptWhole(`Open ${code}`),
    switching: {
      open: "Switch off",
      label: (code: string) => keptWhole(`Switch off ${code}`),
      warning: (code: string, uses: number) =>
        keptWhole(`Switch off ${code}? It can’t be used again.${uses === 0 ? "" : ` ${bookingsKeep(uses)} it.`}`),
      confirm: "Switch off",
      sending: "Switching off…",
    },
    /** Several codes chosen in the list, switched off together. */
    switchingSeveral: {
      open: "Switch off",
      sending: "Switching off…",
      ask: (codes: readonly string[], uses: number) => {
        const it = codes.length === 1 ? "it" : "them";
        return keptWhole(
          `Switch off ${named(codes)}? ${codes.length === 1 ? "It" : "They"} can’t be used again.${
            uses === 0 ? "" : ` ${bookingsKeep(uses)} ${it}.`
          }`,
        );
      },
      done: (count: number) => keptWhole(`${String(count)} switched off.`),
      notDone: (count: number) => keptWhole(`${String(count)} not switched off.`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      code: "4–16 letters or digits, no spaces.",
      count: "A typed code is made once. Generate to make more.",
      value: "A percentage is 1–100. An amount is whole rupees.",
      cap: "Only a percentage takes a cap.",
      covers: "Choose what it applies to.",
      expires_on: "The last day can’t be in the past.",
      max_uses: "Generated codes are single-use.",
      code_exists: "That code already exists.",
      in_use: "A booking has used it. Switch it off instead.",
      not_found: changed("That code no longer exists."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  rules: {
    groups: {
      moves: "Moves, cancels and no-shows",
      booking: "Booking and payment",
      field: "Visits in the field",
      reminders: "Reminders and replacements",
      referrals: "Referrals",
      tryon: "Try-on",
      leads: "Leads",
      cohorts: "Cohorts",
      marketing: "Marketing",
      care: "Customer Care",
      reports: "Reports",
      stock: "Stock",
      purchasing: "Purchasing",
      supply_plan: "Supply plan",
      limits: "Daily limits",
      console: "The console",
      other: "Other policies",
    },
    lateFees: "Late fees are set in Services and fees",
    allowed: (min: number, max: number, unit: string) => keptWhole(`${String(min)}–${String(max)} ${unit}`),
    /** A figure read in words, its range as the words say it: "5 pm to 10 pm, on a 24-hour clock". */
    allowedWords: (min: string, max: string, how: string) => keptWhole(`${min} to ${max}, ${how}`),
    /** An hour of the day, typed on a 24-hour clock and read as "6 pm". */
    allowedHours: "on a 24-hour clock",
    hour: (hour: number) => {
      if (hour === 0) return "midnight";
      if (hour === 12) return "12 pm";
      return hour < 12 ? `${String(hour)} am` : `${String(hour - 12)} pm`;
    },
    /** A time of the day, chosen on a clock and read as "9:30 am". */
    allowedTimes: "as a time of day",
    time: (minute: number) => {
      const [hour, past] = [Math.floor(minute / 60), minute % 60];
      if (minute === 0) return "midnight";
      if (minute === 720) return "12 pm";
      const clock = hour % 12 === 0 ? 12 : hour % 12;
      const at = past === 0 ? String(clock) : `${String(clock)}:${String(past).padStart(2, "0")}`;
      return hour < 12 ? `${at} am` : `${at} pm`;
    },
    /** A day of the week, typed 0 for Sunday to 6 for Saturday and read by its name. */
    allowedDays: "0 for Sunday",
    weekday: (day: number) =>
      ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][day] ?? String(day),
    /** A figure typed outside its bounds, said in the hint's place, since it leaves Save with nothing to send. */
    outOfBounds: (min: string, max: string) => keptWhole(`Enter ${min}–${max}.`),
    save: "Save",
    saving: "Saving…",
    saved: "Saved.",
    reset: "Reset to default",
    resetLabel: (rule: string) => keptWhole(`Reset ${rule} to default`),
    wasReset: "Back to the default.",
    /** Beside the reset of a rule set by hand. */
    notDefault: "Not the default.",
    undo: "Undo",
    /** Beside the title of a page of policies the person may read and not change. */
    viewOnly: "View only",
    /** The open-keyed rule's extra row: a currency, and its rate. */
    keyName: "Currency code, as USD",
    keyValue: "Rate, Rs.",
    add: "Add",
    defaultKey: "Every other currency",
    /**
     * The boxes of a rule with one figure per key: the kinds of visit and the
     * task queues, as the rest of the console names them. A base ops name
     * themselves shows as they typed it.
     */
    keyNames: {
      no_show_wait_min: dispatch.typeNames,
      late_change_charge: dispatch.typeNames,
      same_day_booking: dispatch.typeNames,
      po_own_approval: { drafter: "On its drafter’s approval" },
      whatsapp_menu: { new_people: "For new people" },
      booking_rules: {
        step: "Starts every",
        arrival: "Arrives within",
        wrap_up: "Wrap-up after each visit",
        lead: "Lead time for today",
        break: "Break",
        break_from: "Break taken from",
        break_to: "Break taken by",
        visits: "Most visits a day",
        fits: "Most fits a day",
      },
      working_hours: { opens: "Day starts", closes: "Day ends" },
      drive_estimate: {
        road_factor: "Road distance",
        peak_kmh: "Speed in the rush",
        offpeak_kmh: "Speed otherwise",
        parking: "To park and reach the door",
        least: "Shortest drive",
        morning_from: "Morning rush from",
        morning_to: "Morning rush until",
        evening_from: "Evening rush from",
        evening_to: "Evening rush until",
      },
      allotment: {
        overflow: "Overflow ring",
        overflow_cost: "Going into the ring",
        stockroom_cost: "Hair patch in the stockroom",
        no_piece_cost: "Hair patch nowhere in the city",
        share_cost: "Each hour more booked that week",
      },
      steering: {
        recommended: "Marked Recommended",
        drive_cap: "Extra driving allowed",
      },
      drive_times: { use: "Used for booking and the plan" },
      drive_learning: {
        min_drives: "Drives before an hour is used",
        weeks: "Weeks learned from",
        spread: "Learned within, either way",
      },
      no_show_charge: dispatch.typeNames,
      // What a waiver gives back (docs/decisions/0088-every-policy-in-the-console.md).
      no_show_waiver: { payment: "The visit’s payment", credit: "The free service visit used" },
      task_sla_hours: tasks.groups,
      // The phone's two bounds.
      phone_clock: {
        before_start: "Earliest check-in before the start",
        held_offline: "Longest a phone may stay offline",
      },
      // The pay sheet's countdown and the grace after it (docs/decisions/0068-a-paid-hold-is-kept.md).
      payment_hold: {
        countdown: "Payment countdown",
        grace: "Grace after the countdown",
      },
      // The Technicians page's two figures.
      technician_work: {
        period: "Figures counted over",
        over_by: "Overrun from",
      },
      // The days the next visit turns on (docs/decisions/0086-the-next-visit-is-offered.md).
      booking_days: {
        first_fit_lead: "Demo to first fit",
        /** Named where a package's cadence reaches past the horizon (Settings · Packages). */
        service_every_days: "A package’s service visits",
        /** Named where a client's own does, set by a technician at a service. */
        own_service_every_days: "A client’s own service interval",
        at_risk_after_due: "At risk after the due date",
        first_fit_to_book: "First fit booked within",
        horizon: "Bookable ahead",
        invoice_prompt: "New invoice shown on Home",
        replacement_order_lead: "Order a replacement before it’s due",
      },
      // What a referral earns, each side apart (docs/decisions/0107-referral-rewards-in-the-console.md).
      referral_reward: {
        referrer_visits: "Referrer",
        friend_visits: "Friend",
        valid_days: "Free service visits valid for",
      },
      // What marks an ad held back (docs/decisions/0426-the-marketing-page.md).
      ad_limits: {
        budget_lost: "Budget runs out from",
        rank_lost: "Ranks too low from",
        seen_often: "Seen too often from",
        weak_opening: "Weak opening under",
        few_arrive: "Few arrive under",
      },
      // Remedies (docs/decisions/0143-remedies.md).
      remedy_limit: { visits: "Free service visits", days: "Over" },
      // The national daily ceilings (src/policy/ops-settings-ceilings.ts).
      daily_ceilings: {
        login_code: "App login codes",
        tech_code: "Technician login codes",
        form_code: "Site WhatsApp codes",
        upload: "Try-on photographs",
        render: "Try-on looks",
        result_read: "Try-on results opened",
        geocode: "Address lookups",
        route: "Drive times",
        route_map: "Day maps",
      },
      // The rest of the rules (docs/decisions/0193-the-rest-of-the-rules-in-the-console.md).
      payment_links: {
        holds_hours: "Holds the time for",
        closes_before_hours: "Closes before the visit",
        pay_within_days: "Custom order’s link open for",
        one_visit_days: "Days to pay after a one visit",
        advance_percent: "Advance, share of the fit price",
        advance_hours: "Advance link open for",
      },
      ratings: {
        low_below: "Care call under",
        average_days: "Technician’s average over",
        shown_from: "Shown from",
        rate_within_days: "Rated within",
      },
      call_hours: { opens: "Calls from", closes: "Calls until" },
      promotion_hours: { opens: "Messages from", closes: "Messages until" },
      person_limits: {
        talks: "Conversations by phone",
        unanswered: "Calls not answered",
        promotions: "Promotional messages",
      },
      // A patch we did not supply (docs/decisions/0407-the-patch-they-wear.md).
      patch_wear: {
        mono: PATCH_NAMES.mono,
        french_lace: PATCH_NAMES.french_lace,
        silk: PATCH_NAMES.silk,
        skin: PATCH_NAMES.skin,
        other: PATCH_NAMES.other,
        call_days: "Growth call before it ends",
      },
      // Following up leads (docs/decisions/0413-leads-for-growth.md).
      lead_follow_up: { first_contact: "New lead called within", tries: "Offer Mark lost after" },
      refused_messages: { share: "Tell Care from", least: "Counted from" },
      stock_watch: {
        expiry_warning_days: "Expiry flagged within",
        demand_days: "Look ahead for demand",
        transfer_overdue_days: "Transfer overdue after",
      },
      stock_usage: {
        days: "Usage compared over",
        over_percent: "Flag a technician over expected by",
        min_visits: "Once they have done",
        write_offs: "Flag a kit at",
      },
      stock_quality: {
        failure_days: "Failure rates over the last",
        pace_days: "Usage pace over the last",
        fewest_fitted: "Mark a rate once fitted",
      },
      cycle_counts: {
        weekly: "Weekly items, every",
        monthly: "Monthly items, every",
        quarterly: "Quarterly items, every",
        recount_above_percent: "Recount a difference above",
      },
      kit_check: {
        from_hour: "Evening kit check from",
        one_visit_range: "Hair patches for a one-visit fit",
        top_up_weekday: "Week’s top-up on",
      },
      forecast_assumptions: {
        baseline_periods: "Baseline averaged over",
        learning_days: "Rates learned over the last",
        enough_to_learn: "Learned once there are",
        due_booking_percent: "Due clients who book",
        consultation_fit_percent: "Demos that fit",
        consultation_to_fit_days: "Demo to fit",
      },
      // The reply clock (docs/decisions/0132-the-reply-clock.md), its times to the minute (docs/decisions/0322-care-times.md).
      care_times: {
        opens: "Care opens",
        closes: "Care closes",
        first_reply: "First reply within",
        answered_by: "After-hours messages answered by",
        lead_alert: "Priority message rings again after",
      },
    } as Readonly<Record<string, Readonly<Record<string, string>>>>,
    /** Each choice a rule of choices offers, by the rule's name. */
    choiceNames: {
      late_change_charge: { nothing: "Nothing", late_fee: "Late fee", visit: "The full visit" },
      no_show_charge: { nothing: "Nothing", late_fee: "Late fee", visit: "The full visit" },
      no_show_waiver: { refunded: "Refunded", kept: "Kept", returned: "Returned", spent: "Spent" },
      same_day_booking: { yes: "Yes", no: "No" },
      drive_times: { learned: "Learned, where enough drives", estimate: "The estimate only" },
      po_own_approval: { alone: "Approved", second: "Waits for a second manager" },
      whatsapp_menu: { on: "On", off: "Off" },
    } as Readonly<Record<string, Readonly<Record<string, string>>>>,
    /** The check before a rule is sent: each figure that moves, the old beside the new. */
    confirm: {
      /** A figure as a row reads it: "200 metres", "Rs. 5,00,000", "20%", "30 days", "1 visit". */
      figure: figureWords,
    },
    /** A section's Save sends its rules one by one, so a refusal speaks for its own rule only. */
    outside: (field: string, range: string) => keptWhole(`${field}: ${range}`),
    /** A choice refused: where the field is one of a list. */
    chooseOne: "Choose one of its options.",
    figures_conflict: (field: string, reached: string) => keptWhole(`“${field}” must be at least “${reached}”.`),
    /** The same of two times of day, which may not be one time; and of two that may. */
    times_conflict: (field: string, reached: string) => keptWhole(`“${field}” must be after “${reached}”.`),
    times_before: (field: string, reached: string) => keptWhole(`“${field}” can’t be before “${reached}”.`),
    /** A rule refused against another rule, by the rule saved, or its box, then the rule it is held to. */
    crossConflicts: {
      "checkin_radius_m|checkin_radius_approximate_m":
        "The check-in radius can’t be wider than “Check-in radius at a rough pin”.",
      "checkin_radius_approximate_m|checkin_radius_m":
        "The radius at a rough pin can’t be narrower than the check-in radius, nationally or in any city.",
      "address_unlock_hour|reminder_hour":
        "The address can’t unlock before reminders go out, nationally or in any city.",
      "reminder_hour|address_unlock_hour": "Reminders can’t go out after the address unlocks.",
      "promotion_hours|reminder_hour":
        "Promotional message hours must end after reminders go out, nationally and in every city.",
      "reminder_hour|promotion_hours": "Reminders must go out before promotional message hours end.",
      "booking_rules|working_hours": "The break must fall within the working day.",
      "working_hours|booking_rules": "The working day must hold the break.",
      "task_lapse_days|task_sla_hours": "Tasks can’t lapse before their longest deadline.",
      "task_sla_hours|task_lapse_days": "A deadline can’t run longer than tasks wait before they lapse.",
      "planning_horizon_periods|supplier_items":
        "The forecast must look past the longest supplier lead time and one period.",
      "planning_period_days|supplier_items":
        "With periods this short, the forecast no longer looks past the longest supplier lead time.",
    } as Partial<Readonly<Record<string, string>>>,
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "Out of range.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /**
   * The day's half-slot times, from which the windows are read (docs/decisions/0102-window-times.md). No board draws
   * them. A change applies from a day nothing is booked or bookable on, and none is ever taken back.
   */
  windowTimes: {
    title: "Day times",
    /** The times in force, as their panel's title says it: "In force since 1 Nov"; the first times, as set. */
    inForceSince: (date: string | null) =>
      keptWhole(date === null ? "In force as first set" : `In force since ${date}`),
    window: { morning: "Morning", afternoon: "Afternoon", evening: "Evening" },
    formTitle: "Change the times",
    appliesFrom: "From",
    /** The first day a change may take, after the last a client can book and the last visit booked. */
    earliest: (date: string) => keptWhole(`The earliest is ${date}.`),
    /** A start's box, by its window: "Morning starts", "Afternoon’s third part starts". */
    start: (window: string, position: number) =>
      keptWhole(position === 1 ? `${window} starts` : `${window}’s ${PARTS[position] ?? String(position)} part starts`),
    dayEnd: "The day ends",
    /** What a change will set, read beneath its boxes. */
    summary: "What changes",
    add: "Set",
    /** A window's line: "Morning: 9 am–12 noon → 9:30 am–12:30 pm". */
    change: (window: string, was: string, now: string) =>
      keptWhole(was === now ? `${window}: ${now}` : `${window}: ${was} → ${now}`),
    from: (date: string) => keptWhole(`From ${date}.`),
    set: "Set.",
    history: "Changes",
    setBy: (from: string, who: string, when: string) => keptWhole(`From ${from}, set by ${who} on ${when}`),
    /** What a change sets, beneath who set it: "Morning 9:30 am–12:30 pm · Afternoon …". */
    sets: (windows: readonly string[]) => windows.join(" · "),
    none: "No changes yet.",
    /** The last change, still to come, taken back: its days go back to the times before it. */
    withdrawing: {
      open: "Withdraw",
      label: (from: string) => keptWhole(`Withdraw the change from ${from}`),
      warning: (from: string) =>
        keptWhole(`Withdraw the change from ${from}? Those days go back to the times before it.`),
      confirm: "Withdraw",
      sending: "Withdrawing…",
      keep: true,
    },
    withdrawn: "Withdrawn.",
    errors: {
      not_permitted: NOT_PERMITTED,
      slot_times_too_soon: "That day is too soon: pick one from the earliest.",
      slot_times_in_use: "A visit is booked or held on that day or after, so its times stay.",
      not_found: "Already withdrawn.",
      not_eight_starts: "Give all eight starts.",
      not_a_time: "Give each time as hh:mm.",
      not_in_order: "Each start must follow the one before.",
      half_slot_too_short: "Each part needs at least 45 minutes, the last one to the day’s end included.",
      outside_the_day: "Keep the day between 6 am and 10 pm.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** No board draws the days no visit is offered. */
  blackouts: {
    title: "Closed days",
    /** A day closed in one city closes no other (docs/decisions/0119-blackouts-by-city-and-trained-fitters.md). */
    city: "City",
    everyCity: "Every city",
    reason: "Reason",
    formTitle: "Close days",
    add: "Close",
    /** What closing the days leaves to move, said before they are closed. */
    stranded: (visits: number) =>
      `${String(visits)} ${visits === 1 ? "visit is" : "visits are"} booked on these days. Move ${
        visits === 1 ? "it" : "them"
      } on the dispatch board.`,
    uncounted: "Booked visits couldn’t be counted. Check the dispatch board.",
    none: "No closed days.",
    /** "20 to 22 Oct"; one day is written by its caller, "Tue 20 Oct". */
    period: (from: string, to: string) => keptWhole(from === to ? from : `${from} to ${to}`),
    setBy: (who: string, when: string) => keptWhole(`Closed by ${who} on ${when}`),
    unrecorded: "Closed before this page existed.",
    booked: (visits: number) =>
      `${String(visits)} ${visits === 1 ? "visit is" : "visits are"} still booked. Move ${
        visits === 1 ? "it" : "them"
      } on the dispatch board.`,
    show: "See on the board",
    /** The link's whole name, since the list holds many and each link says the same. */
    showLabel: (period: string) => keptWhole(`See ${period} on the board`),
    reopening: {
      open: "Reopen",
      /** The button's whole name, since the list holds many and each button says the same. */
      label: (period: string) => keptWhole(`Reopen ${period}`),
      warning: (period: string) => keptWhole(`Reopen ${period}?`),
      confirm: "Reopen",
      sending: "Reopening…",
    },
    /** A run of days as its box names it: "20 to 22 Oct, Gurgaon". */
    named: (period: string, city: string) => keptWhole(`${period}, ${city}`),
    /** Several runs chosen in the list, reopened together. */
    reopeningSeveral: {
      open: "Reopen",
      sending: "Reopening…",
      ask: (periods: readonly string[]) => keptWhole(`Reopen ${named(periods)}?`),
      done: (count: number) => keptWhole(`${String(count)} reopened.`),
      notDone: (count: number) => keptWhole(`${String(count)} not reopened.`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      days: WAITING_FOR.days,
      from: "The first day can’t be in the past.",
      to: "The last day must follow the first, within a month.",
      reason: "Up to 60 characters, starting with a letter or a digit.",
      city: "Choose one of our cities.",
      not_found: changed("Already reopened."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /**
   * Settings · Consultation and fees (docs/decisions/0085-services-ops-can-edit.md): the consultation clients book and
   * the two late fees. Every other service is a package's (Settings · Packages, docs/decisions/0211-packages.md).
   */
  services: {
    consultation: "Demo",
    ownPatch: "Service, your own hair patch",
    lateFees: "Late fees",
    rows: { name: "Name", description: "Description", noDescription: "None", length: "Length", price: "Price" },
    minutes: (minutes: number) => keptWhole(`${String(minutes)} min`),
    unit: "min",
    unpriced: "Not priced",
    lateFeeNames: { late_fee_first_fit: "On a first fit", late_fee_replacement: "On a replacement" },
    /** The link to the rule that says when a late fee is charged. */
    lateFeeRule: "When it’s charged",
    errors: {
      not_permitted: NOT_PERMITTED,
      name: "2–60 characters, starting with a letter or digit.",
      description: "Keep it to one line.",
      minutes: "Between 30 minutes and the length of a day.",
      service_exists: "That name is already in use.",
      last_of_kind: "Clients would have nothing of this kind to book. Keep it offered.",
      in_use: "It belongs to a package. Change it in Packages.",
      not_found: changed("No longer exists."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    /**
     * Add-ons, such as dye: each one's price, length, the visits it goes with, what it takes from the kit, whether it
     * is offered, and the visits where its price or length differ (docs/decisions/0431-add-ons.md).
     */
    addOns: {
      add: "Add an add-on",
      create: "Add",
      added: "Add-on added.",
      name: "Name",
      notSet: "Not set",
      rows: { goesWith: "Goes with", kit: "Uses from the kit", offered: "Offered" },
      nothing: "Nothing",
      on: "On",
      off: "Off",
      /** Offered reads so until it has both a price and a length. */
      waiting: "No, until it has a price and a length",
      /** The visits it may go with, as a box names them and as a row lists them: "First fits, service visits". */
      kindsOf: { first_fit: "First fits", service: "Service visits", replacement: "Replacements" },
      goesWith: (kinds: readonly string[]) =>
        kinds.map((kind, at) => (at === 0 ? kind : kind.toLowerCase())).join(", "),
      differentFor: "Different for",
      addVisit: "Add a visit",
      /** "Dye: add a visit" */
      addVisitTo: (name: string) => keptWhole(`${name}: add a visit`),
      visitAdded: "Visit added.",
      visit: "Visit",
      choose: "Choose a visit",
      minutes: "Length, min",
      kinds: { first_fit: "First fit", service: "Service visit", replacement: "Replacement" },
      /** "First fit, Mane Man Celebrity"; "Replacement" where the service is named as its kind. */
      visitName: (kind: string, name: string) =>
        keptWhole(name.toLowerCase() === kind.toLowerCase() ? kind : `${kind}, ${name}`),
      /** "Rs. 1,200 incl. 5% GST · 45 min" */
      both: (price: string, minutes: string) => `${price} · ${keptWhole(minutes)}`,
      errors: {
        name: `Up to ${String(ADD_ON_NAME_MAX)} characters, a name no other add-on has.`,
        minutes: `Between ${String(ADD_ON_MINUTES_BOUNDS.min)} and ${String(ADD_ON_MINUTES_BOUNDS.max)} minutes.`,
        goes_with: "Tick a visit it goes with.",
        consumable: "Choose an item in the kit.",
        visit: "Choose a visit.",
        not_found: changed("No longer exists."),
        not_permitted: NOT_PERMITTED,
        offline: OFFLINE,
        unknown: FAILED,
      },
    },
  },
  // No design draws them (docs/decisions/0165-suppliers.md).
  /** The consumables and each service's expected use (docs/decisions/0087-consumables-and-stock.md). */
  suppliers: {
    title: "Suppliers",
    columns: {
      supplier: "Supplier",
      country: "Country and currency",
      items: "Items",
      openOrders: "Open orders",
      terms: "Terms",
    },
    /** Beside how many items a supplier lists, and how many of its orders are open: those that need something. */
    noPrice: (count: number) => keptWhole(`${String(count)} no price`),
    late: (count: number) => keptWhole(`${String(count)} late`),
    itemsMeta: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "item" : "items"}`),
    openMeta: (count: number) => keptWhole(`${String(count)} open`),
    /** "India, INR" */
    countryCurrency: (country: string, currency: string) => keptWhole(`${country}, ${currency}`),
    /** The share of a supplier's orders over the scorecard's window that came on time and whole. */
    onTimeMeta: (percent: number) => `${String(percent)}% on time, in full`.replaceAll(" ", "\u00a0"),
    find: "Find a supplier",
    /** Those no longer bought from, folded in a panel beneath those who are. */
    retiredTitle: "Retired suppliers",
    none: "No suppliers yet.",
    terms: (days: number) => keptWhole(days === 0 ? "On delivery" : `${String(days)} days`),
    warranty: (days: number) => keptWhole(days === 0 ? "None" : `${String(days)} days`),
    active: "Active",
    retired: "Retired",
    /** Its record's values, a line each. */
    rows: {
      name: "Name",
      gstin: "GSTIN",
      country: "Country code",
      currency: "Currency",
      contactName: "Contact",
      contactPhone: "Phone",
      contactEmail: "Email",
      terms: "Payment terms",
      warranty: "Warranty",
      status: "Status",
      days: "days",
      none: "None",
    },
    /** Its page's tabs (../route.ts), and the panel of its record's rows beside them. */
    tabs: supplierTabNames,
    details: "Details",
    /** A supplier's page whose link names none. */
    missing: "No supplier at this link.",
    /** The page head's fact of its terms: "Payment terms 30 days". */
    termsFact: (terms: string) => keptWhole(`Payment terms ${terms}`),
    restore: "Restore",
    restoreLabel: (name: string) => keptWhole(`Restore ${name}`),
    retiring: {
      open: "Retire",
      label: (name: string) => keptWhole(`Retire ${name}`),
      warning: (name: string) => keptWhole(`Retire ${name}? Their open orders stay.`),
      confirm: "Retire",
      sending: "Retiring…",
    },
    added: "Added.",
    form: {
      addTitle: "Add a supplier",
      name: "Name",
      gstin: "GSTIN (optional)",
      country: "Country code",
      currency: "Currency",
      contactName: "Contact (optional)",
      contactPhone: "Phone, with country code (optional)",
      contactEmail: "Email (optional)",
      terms: "Payment terms, days",
      warranty: "Warranty, days",
      add: "Add",
    },
    item: {
      columns: ["Item", "Their code", "Price", "Pack", "Minimum", "Lead time"],
      none: "Nothing listed yet.",
      allListed: "Every item is listed.",
      addItems: "Add items",
      addItemsTo: (name: string) => keptWhole(`Add items to ${name}`),
      addCount: (count: number) => (count === 1 ? "Add 1 item" : `Add ${String(count)} items`),
      atOnce: `Up to ${String(SUPPLIER_BOUNDS.itemsAtOnce)} at once`,
      added: (count: number) => (count === 1 ? "1 item added" : `${String(count)} items added`),
      find: "Find an item",
      /** A figure not filled in yet: a badge in the items table, and the row's value in the item's own drawer. */
      noPrice: "No price",
      noLead: "No lead time",
      notSet: "Not set",
      consumable: "Item",
      gst: "GST",
      gstRate: (percent: number) => keptWhole(`${String(percent)}%`),
      /** "INR 650 per bottle" */
      perSku: (price: string, sku: string) => keptWhole(`${price} per ${sku}`),
      /** "12 bottles" */
      amount: (figure: number, sku: string) => amountOf(figure, sku),
      minimum: "Minimum order",
      days: (days: number) => keptWhole(`${String(days)} days`),
      /** An item's values, a line each. */
      rows: {
        theirCode: "Their code",
        price: (sku: string, gst: boolean) => keptWhole(perSkuPrice(sku, gst)),
        pack: "Pack size",
        lead: "Lead time",
      },
      removing: {
        open: "Remove",
        label: (name: string) => keptWhole(`Remove ${name}`),
        confirm: "Remove",
        sending: "Removing…",
      },
      removeQuestion: (item: string, supplier: string) => keptWhole(`Take ${item} off ${supplier}’s list?`),
    },
    errors: {
      name: "Another supplier has that name.",
      gstin: "15 characters: 07AABCK1234M1Z5.",
      country: "Two letters: IN.",
      currency: "Three letters: INR.",
      contact_name: "Up to 80 characters.",
      contact_phone: "With its country code: +919810000001.",
      contact_email: "An email address.",
      payment_terms_days: "Whole days, up to 365.",
      warranty_days: "Whole days, up to 3,650.",
      their_code: "Up to 40 characters.",
      unit_price: "A price, to two places.",
      pack_size: "A whole number, 1 or more.",
      minimum_order: "A whole number, 1 or more.",
      lead_time_days: "Whole days, up to 365.",
      consumable_code: changed("That item is no longer listed."),
      consumable_codes: changed("That item is no longer listed."),
      id: changed("That supplier is gone."),
      not_found: changed("That supplier is gone."),
      invalid_request: "Check the name, the GSTIN (15 characters) and the phone (10 digits).",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  consumables: {
    find: "Find an item",
    title: "Consumables",
    /** The hair systems in stock, each a stock code of its own, apart from what a visit uses up. */
    hairSystems: "Hair patches",
    noHairSystems: "No hair patches in stock yet.",
    /** What a technician's kit holds and no visit uses up (docs/decisions/0378-tools-and-kits.md). */
    tools: "Tools",
    noTools: "No tools yet.",
    /** A cost of nothing, which no stock costs us: not entered yet. */
    noCost: "Not set",
    add: "Add a consumable",
    consumableColumn: "Consumable",
    hairSystemColumn: "Hair patch",
    toolColumn: "Tool",
    costColumn: "Cost each",
    skuColumn: "SKU",
    none: "No consumables yet.",
    /** Items no longer offered, folded beneath those in use, each list's own. */
    retiredConsumables: "Retired consumables",
    retiredHairSystems: "Retired hair patches",
    retiredTools: "Retired tools",
    states: {
      offered: "In use",
      retiring: (from: string) => keptWhole(`In use until ${from}`),
      retired: (from: string) => keptWhole(`Retired from ${from}`),
    },
    /** A row's name, read as what pressing it does. */
    open: (name: string) => keptWhole(`Open ${name}`),
    /** Its record's values, a line each. */
    rows: {
      name: "Name",
      sku: "SKU",
      size: "Size",
      unit: "Unit",
      cost: "Cost each",
      kit: "Kit low at",
      store: "Hub or stockroom low at",
      central: "Warehouse low at",
      shelf: "Shelf life",
      status: "Status",
    },
    noLevel: "None",
    days: "days",
    /** "Keeps 180 days", what a lot with no expiry of its own is given. */
    shelfLife: (days: number | null) => keptWhole(days === null ? "Does not expire" : `Keeps ${String(days)} days`),
    deleted: "Deleted.",
    retire: "Retire",
    retireLabel: (name: string) => keptWhole(`Retire ${name}`),
    restore: "Restore",
    restoreLabel: (name: string) => keptWhole(`Restore ${name}`),
    // No design draws it (docs/decisions/0156-hair-systems-in-stock.md).
    form: {
      addTitle: "Add a consumable",
      addTool: "Add a tool",
      changeTitle: (name: string) => keptWhole(`Change ${name}`),
      name: "Name",
      sku: "SKU",
      size: "Size",
      unit: "Unit",
      cost: "Cost each, Rs.",
      kit: lowAt("Kit"),
      store: lowAt("Hub or stockroom"),
      central: lowAt("Warehouse"),
      shelf: "Shelf life, days (optional)",
      add: "Add",
      added: "Added.",
    },
    retiring: {
      from: "Retire from",
      question: (name: string, from: string) =>
        keptWhole(`Technicians can’t log ${name} from ${from}. Past jobs keep it.`),
      toolQuestion: (name: string, from: string) =>
        keptWhole(`${name} can’t be added or requested from ${from}. The ones you have stay.`),
    },
    usage: {
      title: "Expected use per visit",
      /** The grid's first column, a service a row. */
      visit: "Visit",
      change: "Change",
      service: "Service",
      /** Beneath the services offered, those retired, whose visits sold before are still done. */
      retired: "Retired",
      quantity: (name: string, unit: string) => keptWhole(`${name}, ${unit} per visit`),
      noneOffered: "Add a consumable first.",
      none: "None",
      whole: "A whole number up to 999, or blank.",
    },
    /** A size typed that is not a figure, or not one the API takes. */
    wholeSize: keptWhole(`A whole number from 1 to ${quantity(CONSUMABLE_BOUNDS.maxSkuSize)}.`),
    /** The cost refused, with the most the API takes. */
    costUpTo: (most: string) => keptWhole(`Enter whole rupees, up to ${most}.`),
    /** A refusal, said of the box it names (src/routes/ops/consumables.ts). */
    errors: {
      not_permitted: NOT_PERMITTED,
      name: "That name is taken, or doesn’t start with a letter or digit.",
      sku: "Letters only: bottle, pack.",
      sku_size: "A supplier sells it in this size. Add another size as a new item.",
      unit: "Letters only: strip, ml, sachet.",
      sku_cost: "Enter the cost in whole rupees.",
      reorder_kit: "A whole number, or blank.",
      reorder_store: "A whole number, or blank.",
      reorder_central: "A whole number, or blank.",
      shelf_life_days: "A whole number of days, or blank.",
      from: "Today or later.",
      tier: "That service no longer exists.",
      items: "Unknown or repeated consumable.",
      ...ITEM_KEPT,
      not_found: changed("No longer listed."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The job sheet the technician app reads: each kind of visit's checklist and the partial reasons. */
  jobSheet: {
    title: "Job sheet",
    kind: "Kind of visit",
    checklist: (type: string) => keptWhole(`${type} checklist`),
    reasons: "Partial reasons",
    /** Why a client is not going ahead after a consultation (docs/decisions/0149-lost-reasons.md). */
    lostReasons: "Reasons not going ahead",
    /** Why a hair system could not be fitted today (docs/decisions/0270-the-design-checks-api-side.md). */
    notFittedReasons: "Reasons not fitted",
    /** Why a hair system failed (docs/decisions/0273-why-a-hair-system-failed.md). */
    failureReasons: "Reasons a hair patch failed",
    item: (position: number) => keptWhole(`Item ${String(position)}`),
    clientWords: (position: number) => keptWhole(`Item ${String(position)}, as the client reads it`),
    clientNote: "Beneath each item, what the client’s record says. Leave it empty to show them nothing.",
    clientNone: "Only the technician sees it",
    reason: (position: number) => keptWhole(`Reason ${String(position)}`),
    /** The icons beside an item: each names what it does and the item, so a screen reader says which. */
    up: (label: string) => keptWhole(`Move up: ${label}`),
    down: (label: string) => keptWhole(`Move down: ${label}`),
    remove: (label: string) => keptWhole(`Remove: ${label}`),
    add: "Add an item",
    addReason: "Add a reason",
    retired: "Removed",
    putBack: (label: string) => keptWhole(`Restore: ${label}`),
    putBackButton: "Restore",
    committed: "Default",
    setBy: (who: string, when: string) => keptWhole(`Set by ${who} on ${when}`),
    addButton: "Add",
    saved: "Saved.",
    /** A refusal of the list with the limits the API gave it. */
    limits: {
      items: (most: number) => keptWhole(`Keep 1 to ${String(most)} items.`),
      label: (longest: number) =>
        keptWhole(`Give each item words, up to ${String(longest)} characters, with no repeats.`),
      client: (longest: number) => keptWhole(`Keep the client’s words to ${String(longest)} characters.`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      items: "Keep at least one item.",
      label: "Give each item words, with no repeats.",
      client: "Shorten the client’s words.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** No board draws the Staff page. A change is shown before it is saved. */
  staff: {
    title: "Staff",
    ...placePhrasing,
    zones: "Zones",
    cities: "Cities",
    columns: { person: "Person", roles: "Roles", state: "Status" },
    find: "Find a person",
    /** A record's Status: let in, or kept with their roles but let in nowhere. */
    active: "Active",
    inactive: "Switched off",
    /** Those let in nowhere, folded in a panel beneath those who are. */
    switchedOff: "Switched off",
    /** The list with nobody on it yet: everyone who signs in still sees every section. */
    none: "Nobody added yet.",
    add: "Add a person",
    /** A row's name, read as what pressing it does. */
    open: (email: string) => keptWhole(`Open ${email}`),
    form: {
      /** The console admits one Google group: a person added here signs in once they are in it too. */
      group: "Add them to the ops@maneman.in Google group too, or they can’t sign in.",
      addTitle: "Add a person",
      email: "Sign-in email",
      mobile: "Mobile",
      /** The role they are added with; more are given from their record. */
      role: "Role",
      place: "Where",
      add: "Add",
    },
    saved: "Saved.",
    removed: "Removed.",
    /** Taking a person off the list; they may be added again. */
    removing: {
      open: "Remove",
      label: (email: string) => keptWhole(`Remove ${email}`),
      warning: (email: string) => keptWhole(`Remove ${email} from staff?`),
      confirm: "Remove",
      sending: "Removing…",
    },
    errors: {
      email: "Enter their sign-in email.",
      unreadable_mobile: "Enter a 10-digit Indian mobile.",
      number_in_use: "That’s a client’s mobile. Use another.",
      already_listed: "Already listed. Use Change.",
      place: "Choose where.",
      not_permitted: "You can change staff only where you manage the team.",
      last_admin: "Someone must keep Admin nationally. Give it to someone else first.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    enforcement: {
      title: "Access control",
      off: "Off. Everyone signed in sees every section.",
      on: "On. People see only what their roles give.",
      setBy: (who: string, when: string) => keptWhole(`Changed by ${who} on ${when}`),
      starting: {
        open: "Turn on",
        label: () => "Turn on access control",
        /** It is a role, not a place on the list, that lets someone in. */
        warning: () => "Turn on access control? Only people with a role can use the console.",
        confirm: "Turn on",
        sending: "Saving…",
      },
      stopping: {
        open: "Turn off",
        label: () => "Turn off access control",
        warning: () => "Turn off access control? Everyone signed in will see every section.",
        confirm: "Turn off",
        sending: "Saving…",
      },
      /** Typed before access control goes off for everyone. */
      typed: "OFF",
      errors: {
        not_permitted: "Only someone who manages the team nationally can change this.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    tokens: {
      title: "Service tokens",
      none: "No service tokens.",
      addedBy: (who: string, when: string) => keptWhole(`Added by ${who} on ${when}`),
      clientId: "Client ID",
      label: "Name",
      addTitle: "Add a service token",
      removing: {
        open: "Remove",
        label: (label: string) => keptWhole(`Remove ${label}`),
        warning: (label: string) => keptWhole(`Remove ${label}? It’s refused once access control is on.`),
        confirm: "Remove",
        sending: "Removing…",
      },
      errors: {
        client_id: "Paste the client ID exactly as shown.",
        label: "Give it a short name.",
        not_found: changed("No longer listed."),
        not_permitted: "Only someone who manages the team nationally can change service tokens.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
  },
} as const;
