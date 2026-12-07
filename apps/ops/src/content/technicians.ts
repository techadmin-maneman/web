// Technicians: the roster, a technician's page, their leave and phones, and the waiting list's line.

import { amountOf, pluralOf, quantity } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/**
 * The Technicians roster. The design draws five columns; four are answered, and the
 * fifth, Skill, is recorded nowhere (docs/open-points.md, item 59). The phones
 * the board does not draw sit beneath each name.
 */
export const technicians = {
  title: "Technicians",
  /**
   * Four of the design's five columns, and Leave where it draws Skill: nothing
   * records a skill, and a day off is what ops need to see down the roster.
   */
  columns: ["Technician", "City", "Jobs", "Average visit", "On time", "Leave"],
  /** Beside City, for those who may read pay grades; and the state each is in. */
  gradeColumn: "Grade",
  noGrade: "No grade",
  stateColumn: "Status",
  /** Beside the title: "6 in Gurgaon", or "14 technicians" for every city. */
  count: (count: number, city: string | null) =>
    keptWhole(
      city === null ? `${String(count)} ${count === 1 ? "technician" : "technicians"}` : `${String(count)} in ${city}`,
    ),
  /** The folded panel's line: "1 technician, no longer taking visits". */
  switchedOffLine: (count: number) =>
    keptWhole(`${String(count)} ${count === 1 ? "technician" : "technicians"}, no longer taking visits`),
  narrow: "Filter technicians",
  /** The Leave column: away today until when, the first day of leave to come, or nothing. */
  away: (until: string) => keptWhole(`Away until ${until}`),
  from: (date: string) => keptWhole(`From ${date}`),
  /** A phone's row, where the columns' names are not there to say what each part is. */
  phone: {
    onTime: (share: string) => keptWhole(`${share} on time`),
    leaveFrom: (date: string) => keptWhole(`Leave from ${date}`),
  },
  // The board draws no console without technicians.
  empty: "No active technicians.",
  /** The two columns counted from the jobs themselves (src/domain/dispatch/technician-work.ts). */
  work: {
    /** The average itself: "1 h 24 min", and "48 min" under the hour. */
    average: (hours: number, minutes: number) => {
      if (hours === 0) return `${String(minutes)} min`;
      if (minutes === 0) return `${String(hours)} h`;
      return `${String(hours)} h ${String(minutes)} min`;
    },
    /** Over how many days back the two columns count; ops's own period is the first choice. */
    over: "Over",
    days: (days: number) => keptWhole(days === 365 ? "Last 12 months" : `Last ${String(days)} days`),
    /** The same on a phone, where the period's segments share one row. */
    shortDays: (days: number) => keptWhole(days === 365 ? "1 year" : `${String(days)} days`),
    /** When the phone timed fewer jobs than were finished, the average says what it is of: "13 of 14 timed". */
    base: (timed: number, jobs: number) => keptWhole(`${String(timed)} of ${String(jobs)} timed`),
    /** The jobs checked in by the end of the arrival window, of all done: "92%". */
    onTime: (onTime: number, jobs: number) => keptWhole(`${String(Math.round((onTime / jobs) * 100))}%`),
    /** Beneath the table, where the board writes its own note: what the two columns count. */
    period: (from: string, to: string) => keptWhole(`Jobs ${from} to ${to}`),
    /** The board's fifth column, which no route can answer (docs/open-points.md, item 59). */
  },
  /** A technician's head: where they stand today beside their name, their facts beneath, and its actions. */
  head: {
    working: "Working",
    onLeave: "On leave",
    off: "Switched off",
    trained: "Trained to fit",
    notTrained: "Not trained to fit",
    /** "In training until 18 Dec": no visits through that day (ADR 0278). */
    inTraining: (day: string) => keptWhole(`In training until ${day}`),
    /** "Started 3 Mar 2026", where it was given. */
    started: (day: string) => keptWhole(`Started ${day}`),
    /** "Home: Sector 65", where their day starts from. */
    home: (area: string) => keptWhole(`Home: ${area}`),
    /** "Grade: Senior", for those who may read pay grades. */
    grade: (name: string) => keptWhole(`Grade: ${name}`),
    call: "Call",
    /** Their record in Frappe HR, in a new tab. */
    frappe: "Open in Frappe HR",
    edit: "Edit details",
  },
  /** The four figures beneath a technician's head. */
  figures: {
    toCome: "Visits to come",
    jobs: (days: number) => keptWhole(`Jobs, last ${String(days)} days`),
    jobCount: (jobs: number) => keptWhole(`${quantity(jobs)} ${jobs === 1 ? "job" : "jobs"}`),
    onTime: "On time",
    /** How many items their kit is short of for the visits allotted to them: "2 items". */
    kitShort: "Kit short",
    items: (items: number) => keptWhole(`${quantity(items)} ${items === 1 ? "item" : "items"}`),
  },
  /** Our words, all of them: the board draws the roster and no page for one technician. */
  page: {
    back: "All technicians",
    tabsLabel: (name: string) => keptWhole(`${name}: week, hours, leave, phones and kit`),
    notFound: "No longer on the roster.",
  },
  tabs: { week: "This week", hours: "Hours", leave: "Leave", phones: "Phones", kit: "Kit" },
  /** A technician's state on the roster, as its Status column says it. */
  states: { working: "Working", away: "Away", kit_short: "Kit short", training: "In training" },
  /** Above the roster, where the kits couldn’t be read: nobody’s state can say Kit short. */
  kitsUnread: "Couldn’t read whose kit is short.",
  /** Their own week of hours, and where their day starts (docs/decisions/0210-booking-by-start-time.md). */
  hours: {
    weekdays: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    title: "Working hours",
    city: "Their city’s hours, every day",
    /** "Monday to Saturday · 9:00 am to 6:00 pm", one line a run of days with the same hours. */
    line: (days: string, from: string, to: string) => keptWhole(`${days} · ${from} to ${to}`),
    run: (first: string, last: string) => keptWhole(first === last ? first : `${first} to ${last}`),
    off: (days: string) => keptWhole(`Off ${days}`),
    worksOn: "Works on",
    starts: "Starts",
    ends: "Ends",
    useCity: "Their city’s hours",
    ownWeek: "Their own week",
    home: "Day starts from",
    /** Beneath each row's name, as the redesign's rows say what they are. */
    notes: {
      city: "The working day their city keeps, set in Settings.",
      own: "For this technician alone.",
      everyone: "The setting for everyone. Change it for this technician only.",
      home: "Where the first drive of the day is measured from.",
    },
    noHome: "Not set",
    /**
     * How far from home they are offered visits, in a straight line: their own, or everyone's from Settings
     * (docs/decisions/0289-who-takes-a-visit.md). An empty box returns them to everyone's.
     */
    reach: "Radius",
    reachValue: (km: number) => keptWhole(`${String(km)}\u00a0km of home`),
    reachUnit: "km",
    /** Everyone's, before the roster that says how far it is has been read. */
    businessReach: "The setting for everyone",
    search: {
      label: "Search for a place",
      unavailable: "Search isn’t working right now. Try again shortly.",
      attribution: "Powered by Google",
      found: (count: number) => keptWhole(`${String(count)} ${count === 1 ? "place" : "places"} found`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "Pick at least one time that ends after it starts.",
      no_days: "Pick at least one day.",
      ends: "The day ends after it starts.",
      reach: "Enter 1–60 km, or leave it empty for the setting for everyone.",
      not_found: changed("No longer exists."),
      unavailable: "Google couldn’t place it. Try another search.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  week: {
    open: "Open on the board",
    /** Under a day's name: "9 am to 8 pm", "Off", or their city's hours where they keep them every day. */
    hours: (from: string, to: string) => keptWhole(`${from} to ${to}`),
    off: "Off",
    cityHours: "City’s hours",
    /** Today's name in the week, said as well as drawn in brass. */
    today: (day: string) => keptWhole(`${day}, today`),
    /** "10:30 am · Rohit Malhotra · Service visit", a part the visit does not record left out. */
    visit: (time: string, client: string | null, kind: string | null) =>
      [time, client, kind].filter((part) => part !== null).join(" · "),
    /** Beside the week: how long their visit takes; their jobs and how often on time are the page's figures. */
    average: (time: string) => keptWhole(`Average visit ${time}`),
    runsOver: "Runs over the planned length",
  },
  kit: {
    columns: { item: "Item", held: "On hand", status: "Status", counted: "Last counted", actions: "Actions" },
    none: "Kit is empty.",
    /** A row's state where the visits already allotted need more than it holds: "1 bottle short". */
    shortBy: (amount: string) => keptWhole(`${amount} short`),
    /**
     * Above the kit, what it is short of, in SKUs: "17 tape strips" (or "1 tape strip", "6 shampoo sachets") where the
     * name ends in its SKU, "2 cutting combs" where one is a piece ("3 pieces of cotton pads" where the name is of
     * several), else "1 bottle of bonding glue". A name with a capital past its first letter is a brand's, and keeps
     * its case: "1 bottle of Walker Ultra hold". Only visits allotted at the evening's lock count, so it is for the
     * days just ahead.
     */
    shortItem: (name: string, by: number, sku: string) => {
      const named = /[A-Z]/.test(name.slice(1)) ? name : name.charAt(0).toLowerCase() + name.slice(1);
      if (sku === "piece" && /[a-rt-z]$/i.test(named)) return amountOf(by, named);
      const words = named.split(" ");
      const last = (words.pop() ?? "").toLowerCase();
      const skus = pluralOf(sku);
      if (sku === "" || (last !== sku.toLowerCase() && last !== skus.toLowerCase())) {
        return `${amountOf(by, sku)} of ${named}`;
      }
      return [quantity(by), ...words, by === 1 ? sku : skus].join(" ");
    },
    /** Hair systems short, together, as the redesign counts them: "1 hair system". Each is named in its row. */
    shortSystems: (count: number) => keptWhole(`${quantity(count)} ${count === 1 ? "hair system" : "hair systems"}`),
    shortNotice: (items: readonly string[]) => keptWhole(`Short for the visits already allotted: ${items.join("; ")}.`),
    shortUnread: "Couldn’t read what the visits allotted need.",
    askCount: (item: string) => keptWhole(`Ask for a count of ${item}`),
    counting: (firstName: string) => keptWhole(`Count task sent to ${firstName}.`),
  },
  phones: {
    /** A phone whose browser gave no label at login. */
    unlabelled: "Phone",
    /**
     * "Chrome on Android · 3f9a": the browser, and the end of the
     * app's own ID for the phone, so two phones alike can be told apart.
     */
    label: (label: string, id: string) => `${label} · ${id}`,
    /** "Last used 22 Sep 2027, 10:30 am". */
    seen: (when: string) => keptWhole(`Last used ${when}`),
    signedIn: "Signed in",
    signedOut: "Signed out",
    none: "No phones signed in.",
    revoke: "Revoke",
    /** The button's whole name, since a roster holds many phones and each button says "Revoke". */
    revokeLabel: (phone: string, technician: string) => keptWhole(`Revoke ${technician}’s phone (${phone})`),
    confirm: "Revoke this phone",
    revoking: "Revoking…",
    revoked: (date: string) => keptWhole(`Revoked ${date}`),
    /** The board draws no revoke, so nothing writes what one does. */
    warning: "Signs the phone out. They can’t sign in again until you allow it.",
    // The board draws no revoke, so nothing writes what follows one.
    stopped: (date: string) => keptWhole(`Sign-in blocked since ${date}, when a phone was revoked.`),
    outOfCodes: "Out of login codes for today.",
    allow: "Allow sign-in",
    allowing: "Allowing…",
    allowed: "They can sign in again.",
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("That phone is no longer theirs."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /**
   * The design draws no leave anywhere. Leave is recorded here
   * (ADR 0062), and every line below is ours.
   */
  leave: {
    none: "No leave recorded.",
    /** "19 to 23 Sep", and "19 Sep" for a single day. */
    period: (from: string, to: string) => keptWhole(from === to ? from : `${from} to ${to}`),
    add: "Record leave",
    addLabel: (technician: string) => keptWhole(`Record leave for ${technician}`),
    from: "First day",
    to: "Last day",
    /** Said to a screen reader: the question the two ways answer. */
    howLong: "How long",
    wholeDays: "Whole days",
    partDay: "Part of one day",
    fromTime: "From",
    toTime: "Until",
    /** "21 Sep, 2:00 pm to 5:00 pm" */
    hours: (date: string, from: string, to: string) => keptWhole(`${date}, ${from} to ${to}`),
    note: "Note (optional)",
    save: "Record",
    saving: "Recording…",
    /** Taking leave back, which lets those days be worked again, asked once more before it is sent. */
    take: "Cancel leave",
    takeLabel: (period: string, technician: string) => keptWhole(`Cancel ${technician}’s leave, ${period}`),
    check: {
      title: (period: string) => keptWhole(`Cancel leave, ${period}?`),
      line: "They can be booked on those days again.",
      send: "Cancel leave",
      sending: "Cancelling…",
      back: "Keep leave",
    },
    recorded: "Leave recorded.",
    // Leave recorded over jobs already booked moves none of them.
    stranded: {
      title: (count: number) =>
        keptWhole(
          `${String(count)} ${count === 1 ? "visit is" : "visits are"} still booked on these days. Move ${count === 1 ? "it" : "them"} on the dispatch board.`,
        ),
      job: (when: string, client: string) => keptWhole(`${when} · ${client}`),
      noClient: "No client",
      show: "See on the board",
      showLabel: (when: string, client: string) => keptWhole(`See ${client}’s visit, ${when}, on the board`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "The last day must follow the first, within a year, and part of a day must end after it starts.",
      not_found: changed("No longer exists."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  // The board draws no way to add, change or switch off a technician, so every line below is ours.
  fields: {
    name: "Name",
    mobile: "Mobile",
    zone: "Zone (optional)",
    city: "City",
    noCity: "No city yet",
    /** A first fit or a replacement goes only to a technician trained to fit (ADR 0119). */
    fitsTrained: "Trained to fit",
  },
  /** A technician in training takes no visit of any kind, through the day it ends or till ops clear it. */
  training: {
    /** Their details' row. */
    label: "Training",
    /** The day box, when the row is changed: the last day they are in training. */
    until: "In training until",
    /** Their training to come: "Until 20 Oct". */
    upTo: (day: string) => keptWhole(`Until ${day}`),
    /** The box on Add a technician, which may be left blank. */
    optional: "In training until (optional)",
    none: "Not in training",
    /** Their training's day has passed, so they take visits: "Ended 30 Nov". */
    ended: (day: string) => keptWhole(`Ended ${day}`),
  },
  /** Their pay grade, which only Finance give (docs/decisions/0307-the-people-rulings.md). */
  payGrade: {
    label: "Pay grade",
    optional: "Pay grade (optional)",
    none: "No grade, so not paid",
    reading: "Loading grades…",
    failed: "Couldn’t load the pay grades.",
  },
  /** The day they started with us (docs/decisions/0305-a-technicians-start-date.md). */
  started: {
    label: "Start date",
    /** On Add, where it may be left blank, as Zone may. */
    optional: "Start date (optional)",
    none: "Not given",
  },
  /**
   * A technician with no city takes no client bookings until ops set one: a visit goes only to a technician in its
   * own city (docs/decisions/0117-a-technician-takes-visits-in-their-own-city.md).
   */
  noCity: "No city, so no bookings",
  add: {
    open: "Add a technician",
    title: "Add a technician",
    save: "Add technician",
    saving: "Adding…",
    added: (name: string) => keptWhole(`${name} added. They can sign in now.`),
    /** Added, but the grade chosen did not save, so it is given on their details. */
    addedNoGrade: (name: string) => keptWhole(`${name} added. Their pay grade didn’t save. Set it in their details.`),
  },
  details: {
    title: "Details",
    mobile: "Mobile",
    /** The sectors they cover, as ops write them: "Sec 40–65". */
    zone: "Area they cover",
    notSet: "Not set",
    city: "City",
    fitting: "Fitting",
    trained: "Trained",
    notTrained: "Not trained, so no first fits",
    change: "Edit details",
    changeLabel: (name: string) => keptWhole(`Edit ${name}’s details`),
    save: "Save",
    saving: "Saving…",
  },
  /** A technician added by mistake; one with work on record is switched off instead. */
  inUse: "They have work on record. Switch them off instead.",
  switchOff: {
    open: "Switch off",
    openLabel: (name: string) => keptWhole(`Switch off ${name}`),
    /** Said before they are switched off: what it leaves with nobody, which Tasks then raises. */
    warning: (visits: number) =>
      visits === 0
        ? "Signs them out. Nothing is booked on them."
        : `Signs them out. ${String(visits)} upcoming ${visits === 1 ? "visit goes" : "visits go"} back to the dispatch board with nobody, each on Tasks until someone is sent.`,
    /** Their tools, before and after: "Collect Clipper, T-0001; Hair dryer, T-0004." */
    collect: (tools: readonly string[]) => `Collect ${tools.join("; ")}.`,
    tools: "Tools to collect",
    confirm: "Switch off",
    sending: "Switching off…",
    returned: (count: number) =>
      count === 0
        ? "No upcoming visits."
        : `${String(count)} ${count === 1 ? "visit is" : "visits are"} back on the dispatch board.`,
    visit: (when: string, client: string) => keptWhole(`${when} · ${client}`),
    noClient: "No client",
    move: "Reassign on the dispatch board",
  },
  switchOn: {
    note: "Switched off. Can’t sign in or be booked.",
    open: "Switch back on",
    openLabel: (name: string) => keptWhole(`Switch ${name} back on`),
    sending: "Switching on…",
    done: (name: string) => keptWhole(`${name} can sign in again.`),
  },
  switchedOff: "Switched off",
  /** Why an add, a change or a switch was refused; nothing changed either way. */
  errors: {
    number_in_use: "Another active technician signs in with that number.",
    number_in_use_now: "Another active technician now uses this number. Change one of them first.",
    unreadable_mobile: "Enter a 10-digit Indian mobile.",
    name_taken: "Another technician goes by that name. Add a surname or an initial.",
    invalid_request: "Enter their name and a 10-digit Indian mobile.",
    not_found: changed("No longer on the roster."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
} as const;

/*
 * The three sections a client's rights over their own data put in front of ops
 * (docs/decisions/0049-dpdp.md, docs/decisions/0042-client-profile.md). The
 * design draws no board for any of them — they came out of a proof on staging,
 * which found all three API-only — so every line below is a placeholder, and
 * each queue is built as the boards' own queues are (C1 and D1).
 */

/** How long something waiting on ops has left, on Tasks and in every queue: "2 days left", "3 days overdue". */
export const waiting = {
  left: (days: number) => keptWhole(`${String(days)} ${days === 1 ? "day" : "days"} left`),
  today: "Due today",
  over: (days: number) => keptWhole(`${String(days)} ${days === 1 ? "day" : "days"} overdue`),
} as const;
