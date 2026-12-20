// Areas: the waitlist by area, a launch, and the pincodes we serve.

import { quantity } from "@maneman/web-kit/figures";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

const SMALL = new Set(["and", "of"]);

/**
 * India Post's names come in capitals: "MUMBAI SUBURBAN" reads "Mumbai Suburban", "ANDAMAN AND NICOBAR ISLANDS" reads
 * "Andaman and Nicobar Islands". A name already cased is kept.
 */
export const titled = (name: string): string =>
  name === name.toUpperCase()
    ? name
        .toLowerCase()
        .replace(/(^|[\s(-])(\p{L}+)/gu, (whole: string, before: string, word: string, at: number) =>
          at > 0 && SMALL.has(word) ? whole : before + word.charAt(0).toUpperCase() + word.slice(1),
        )
    : name;

/**
 * Areas, under Growth: who waits in each pincode, and every pincode we hold. Both tabs mark a pincode live through
 * one panel, which says who it messages before anything is sent.
 */
export const areas = {
  title: "Areas",
  /** Waiting is the design's waitlist; Served was Settings · Service area. */
  tabs: { waiting: "Waiting", served: "Served" },
  /** Served for a person whose Growth access is not national. */
  servedClosed: "Served needs national Growth access.",
  /** The launch panel, for a pincode chosen on Waiting and for a save on Served alike. */
  launch: {
    label: (pincode: string) => keptWhole(`Mark ${pincode} live`),
    /** Where serving a pincode would switch its city on. */
    switchesOn: (city: string) => keptWhole(`This switches ${city} on.`),
    /** The panel's head for a pincode already live. */
    tellLabel: (pincode: string) => keptWhole(`Tell those waiting in ${pincode}`),
    /** The panel's head for a save on Served that marks several pincodes live. */
    manyLabel: (count: number) => keptWhole(`Mark ${String(count)} pincodes live`),
    title: (alerts: number) =>
      keptWhole(
        alerts === 0 ? "No one will be messaged" : `Messages ${String(alerts)} ${alerts === 1 ? "person" : "people"}`,
      ),
    rows: {
      waiting: "Waiting",
      /** Those who gave the pincode's city and no pincode. */
      inCity: (city: string) => `In ${city}, no pincode`,
      alerts: "Opted in",
      referred: "Referred",
    },
    /** One line a pincode, for a save on Served. */
    line: (pincode: string, area: string, people: number) =>
      keptWhole(`${pincode}, ${area}: ${String(people)} opted in.`),
    /** And one a city, for those who gave it and no pincode. */
    cityLine: (city: string, people: number) => keptWhole(`${city}, no pincode: ${String(people)} opted in.`),
    /**
     * What each of them gets. The words are those of the launch alert the
     * queue sends (`inForce`, src/config/template-versions.ts);
     * the first name is theirs, so the preview shows the placeholder.
     * test/node/apps/ops/ops-content.test.ts holds the two together.
     */
    message: (area: string, bookingUrl: string) =>
      `Hi {first name}, Mane Man now comes to ${area}. Book your free demo: ${bookingUrl}`,
    /** The area a message about several pincodes names, each its own. */
    eachArea: "{area}",
    /** The board's "Send to 84"; with nobody to message, the press only marks the pincode live, and says so. */
    send: (alerts: number) => keptWhole(alerts === 0 ? "Mark live" : `Send to ${String(alerts)}`),
    /** A save on Served sends every change in the table with the messages. */
    saveAndSend: (alerts: number) => keptWhole(`Save and send to ${String(alerts)}`),
    sending: "Sending…",
    /** The board's note beneath the panel, with the figures filled in. */
    note: (quiet: number) => {
      if (quiet === 0) return "Everyone waiting opted in.";
      return `${String(quiet)} didn’t opt in and won’t be messaged.`;
    },
    done: (alerts: number) =>
      keptWhole(alerts === 0 ? "Live. No one messaged." : `Live. ${String(alerts)} messages sent.`),
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: "Unknown pincode. Add it first.",
      launch_in_future: "The launch date must be today or earlier.",
      no_technician: "No technician here yet. Add one, or end one’s training, in Technicians.",
      not_ready:
        "Not ready: no one here is trained to fit, or there’s no stockroom. An Admin can launch from Served with a reason.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** A launch refused for a city not ready, which an Admin may make all the same, with why. */
  notReady: {
    label: "Why launch now",
    launch: "Launch anyway",
  },
  /** Opening a city from India Post's pincodes: a state, its districts, then the pincodes to add, unserved. */
  directory: {
    title: "Add pincodes by district",
    state: "State",
    chooseState: "Choose a state",
    districts: "Districts",
    /** "Pune · 98 pincodes, 12 held" */
    district: (name: string, pincodes: number, held: number) =>
      held === 0
        ? `${name} · ${String(pincodes)} pincodes`
        : `${name} · ${String(pincodes)} pincodes, ${String(held)} held`,
    show: "Show pincodes",
    showing: "Loading…",
    pincodes: "Pincodes",
    columns: ["Pincode", "Area", "District", "Post offices", "Held"],
    /** A pincode the service area holds already: its city. */
    held: (city: string) => keptWhole(`In ${city}`),
    all: "Tick every pincode not held",
    tick: (pincode: string, area: string) => keptWhole(`Add ${pincode}, ${area}`),
    city: "Add them to",
    add: (count: number) => keptWhole(count === 1 ? "Add 1 pincode" : `Add ${String(count)} pincodes`),
    adding: "Adding…",
    /** Beneath Add while pincodes are ticked and no city is chosen. */
    cityFirst: "Choose a city first.",
    added: (count: number, city: string, held: number) =>
      keptWhole(
        `${String(count)} added to ${city}, not served yet.${held === 0 ? "" : ` ${String(held)} already held.`}`,
      ),
    errors: {
      invalid_request: "Check the city.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** Launches scheduled for a later day, served by the cron on the day (docs/decisions/0221-launches-scheduled-paused-and-checked.md). */
  launches: {
    title: "Launches",
    none: "No launches yet.",
    /** "Pune · 5 Nov · 12 pincodes" */
    line: (city: string, day: string, count: number) =>
      keptWhole(`${city} · ${day} · ${count === 1 ? "1 pincode" : `${String(count)} pincodes`}`),
    states: { scheduled: "Scheduled", live: "Live", cancelled: "Cancelled" },
    told: (alerted: number) => keptWhole(alerted === 1 ? "1 told" : `${String(alerted)} told`),
    /** Why the cron has not served it on its day, by the refusal it met. */
    held: {
      no_technician: "Not live: nobody in the city can take a visit yet.",
      not_ready: "Not live: nobody in the city is trained to fit, or there’s no stockroom.",
    },
    cancelLaunch: "Cancel launch",
    cancelLabel: (city: string, day: string) => keptWhole(`Cancel the ${city} launch on ${day}`),
    cancelCheck: (city: string, day: string) => keptWhole(`Cancel the ${city} launch on ${day}?`),
    keep: "Keep it",
    cancelled: "Launch cancelled.",
    schedule: "Schedule",
    scheduleTitle: (count: number, city: string) =>
      keptWhole(count === 1 ? `Schedule 1 pincode in ${city}` : `Schedule ${String(count)} pincodes in ${city}`),
    /** Where the launch would switch its city on, on its day. */
    switchesOn: (city: string) => keptWhole(`Going live switches ${city} on.`),
    day: "Goes live on",
    scheduling: "Scheduling…",
    scheduled: (count: number, day: string) =>
      keptWhole(count === 1 ? `1 pincode goes live on ${day}.` : `${String(count)} pincodes go live on ${day}.`),
    back: "Back",
    errors: {
      invalid_request: "Pick a day after today, for unserved pincodes in this city.",
      already_served: "Some of these are served already.",
      already_scheduled: "Some of these are in another launch.",
      not_found: "That launch has gone live or been cancelled.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** What a city needs before its pincodes are served: each check, as it stands, and where it is put right. */
  readiness: {
    title: "Before it goes live",
    loading: "Checking…",
    checks: {
      technicians: (ready: boolean, count: number) =>
        ready
          ? `${String(count)} ${count === 1 ? "technician" : "technicians"} out of training`
          : "No technician out of training",
      fitters: (ready: boolean, count: number) =>
        keptWhole(ready ? `${String(count)} trained to fit` : "No technician trained to fit"),
      hours: (_ready: boolean, count: number) =>
        keptWhole(count === 0 ? "Working hours set" : `${String(count)} on the city’s hours`),
      homes: (ready: boolean, count: number) =>
        keptWhole(ready ? "Home pins set" : `${String(count)} without a home pin`),
      stockroom: (ready: boolean) => (ready ? "Stockroom set up" : "No stockroom"),
      gst: (ready: boolean) => (ready ? "GST registered for the state" : "No GST registration for the state"),
      centres: (ready: boolean, count: number) =>
        keptWhole(ready ? "Every pincode on the map" : `${String(count)} not on the map yet: placed within the hour`),
    },
    fix: "Fix",
    /** A technician, one trained to fit and a stockroom stop a launch; the rest are for ops to weigh. */
    blocks: "Won’t go live until someone here is trained to fit and there’s a stockroom.",
  },
  /** A city's map and its technicians' reach from home (docs/decisions/0223-reach-from-home.md). */
  reach: {
    title: "Reach",
    mapAlt: (city: string) => `${city}: its pincodes, and each technician’s home and radius`,
    /** The map's colours, each kept whole on its line. */
    key: [
      "Green: served",
      "Grey: not served",
      "Amber: paused",
      "Red: served, beyond every ring",
      "Navy: a technician’s home and radius",
    ],
    outOfReach: (count: number) =>
      count === 1
        ? "1\u00a0served pincode beyond every technician’s ring:"
        : `${String(count)}\u00a0served pincodes beyond every technician’s ring:`,
    unreached: (pincode: string, area: string, nearest: string | null) =>
      keptWhole(nearest === null ? `${pincode} ${area}` : `${pincode} ${area} (nearest ${nearest})`),
    nearest: (name: string, km: number) => keptWhole(`${name}, ${String(km)}\u00a0km`),
    allReached: "Every served pincode is within someone’s ring.",
    unmeasured: "Set your technicians’ homes to see their reach.",
    chooseUnreached: (pincodes: readonly string[]) =>
      keptWhole(
        `Choose ${pincodes.length === 1 ? (pincodes[0] ?? "") : `these ${String(pincodes.length)}`} in the list`,
      ),
    within: (name: string, km: number, ring: number, count: number) =>
      // No dot between its parts, which a narrow screen left hanging at a line's end.
      `${name}: ${String(km)}\u00a0km, ring\u00a0${String(ring)}\u00a0km, ${count === 1 ? "1\u00a0pincode" : `${String(count)}\u00a0pincodes`} within the radius`,
    chooseWithin: (name: string, count: number) =>
      keptWhole(`Choose ${name}’s ${count === 1 ? "1\u00a0pincode" : `${String(count)}\u00a0pincodes`} in the list`),
  },
  /** Demand for pincodes not served yet, and how the last month's launches went (ADR 0224). */
  demand: {
    nextTitle: "Next to open",
    nextNone: "Nobody is waiting or looking anywhere we don’t serve.",
    /** "Gurgaon · Sector 99", or India Post's "Mumbai Suburban, Maharashtra", in its capitals no longer. */
    place: (city: string | null, area: string | null, district: string | null, state: string | null) =>
      [city, area].filter((each) => each !== null).join(" · ") ||
      [district, state]
        .filter((each) => each !== null)
        .map(titled)
        .join(", "),
    /** Those waiting, and those who checked on the site whether we come there. */
    figures: (waiting: number, looked: number) =>
      keptWhole(`${String(waiting)} waiting · ${String(looked)} checked in 90 days`),
    recentTitle: "Last 30 days",
    recentNone: "Nothing launched in the last 30 days.",
    /** Each "·" held to the word before it and the date kept whole, so a narrow screen breaks neither. */
    recent: (pincode: string, area: string, city: string, day: string) =>
      keptWhole(`${pincode} ${area}\u00a0· ${city}\u00a0· ${day.replaceAll(" ", "\u00a0")}`),
    recentFigures: (told: number, booked: number) => keptWhole(`${String(told)} told · ${String(booked)} booked`),
  },
  /** A served pincode taking no new clients for a while; clients we already come to book as before. */
  pause: {
    pause: "Pause",
    resume: "Resume",
    title: (count: number) => keptWhole(count === 1 ? "Pause 1 pincode" : `Pause ${String(count)} pincodes`),
    until: "New clients again from",
    hint: "No new demos till then.",
    pausing: "Pausing…",
    paused: (count: number, day: string) =>
      keptWhole(count === 1 ? `1 pincode paused till ${day}.` : `${String(count)} pincodes paused till ${day}.`),
    resumed: (count: number) => keptWhole(count === 1 ? "1 pincode resumed." : `${String(count)} pincodes resumed.`),
    /** The table's served cell for a pincode paused. */
    chip: (day: string) => keptWhole(`Paused till ${day}`),
    back: "Back",
    errors: {
      invalid_request: "Pick a day after today, for served pincodes only.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** Our words, all of them: adding a pincode the service area does not hold, on Waiting and on Served. */
  add: {
    /** The panel's head on Waiting. */
    label: (pincode: string) => keptWhole(`Add ${pincode}`),
    /** Served's own way in. */
    title: "Add a pincode",
    pincode: "Pincode",
    area: "Area name",
    city: "City",
    chooseCity: "Choose a city",
    noCity: "Your access covers no city.",
    add: "Add",
    adding: "Adding…",
    added: (pincode: string, city: string) => keptWhole(`${pincode} added to ${city}.`),
    badPincode: "Six digits, starting 1–8.",
    badName: "2–40 characters, starting with a letter or digit.",
    errors: {
      pincode_held: "Already added.",
      invalid_request: "Check the pincode, area name and city.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  served: {
    title: "All pincodes",
    /**
     * The file is the one already kept (data/pincodes/README.md), so
     * the screen takes it back rather than asking for 198 rows to be retyped.
     * The rows are for the one-at-a-time change, which is what a launch is.
     */
    city: (city: string, served: number, all: number) => keptWhole(`${city} · ${String(served)} of ${String(all)}`),
    columns: ["Pincode", "Area name", "Served", "Launch date", "Active clients", "Waiting"],
    /** The names people know a pincode by, which the site lists and /book matches (ADR 0347). */
    neighbourhoods: {
      label: "Neighbourhoods",
      hint: "Golf Course Road; Sohna Road",
    },
    narrow: "Filter pincodes",
    yes: "Yes",
    no: "No",
    edit: "Edit",
    editLabel: (pincode: string) => keptWhole(`Edit ${pincode}`),
    editTitle: (pincode: string, area: string) => keptWhole(area === "" ? pincode : `${pincode} · ${area}`),
    /** A pincode we do not go to that nothing names, deleted from its drawer. */
    deleted: (pincode: string) => keptWhole(`${pincode} deleted.`),
    deleteErrors: {
      not_permitted: NOT_PERMITTED,
      not_found: "That pincode is already gone.",
      in_use: "In use by a client, booking or waitlist, so it stays.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    /** The name a row's box holds: a letter or a digit first, as the API takes it. */
    badName: (pincode: string) => keptWhole(`${pincode}: 2–40 characters, starting with a letter or digit.`),
    badNeighbourhoods: (pincode: string) =>
      keptWhole(
        `${pincode}: up to 12 names, no repeats, each 2–40 letters, digits, spaces or . , ' ( ) & -, a letter or digit first.`,
      ),
    save: "Save",
    saving: "Saving…",
    saved: (changed: number, alerted: number) => {
      const pincodes = changed === 1 ? "One pincode changed." : `${String(changed)} pincodes changed.`;
      if (alerted === 0) return pincodes;
      return `${pincodes} ${String(alerted)} WhatsApp ${alerted === 1 ? "message" : "messages"} sending.`;
    },
    /** A row that would serve a pincode from a day still to come, which /book would take bookings for at once. */
    later: (pincode: string) => keptWhole(`${pincode}: the launch date must be today or earlier.`),
    /** Pincodes chosen in the table, served or stopped together once ops say yes. */
    chosen: {
      one: (pincode: string) => keptWhole(`Choose ${pincode}`),
      all: "Choose every pincode shown",
      count: (count: number) => keptWhole(count === 1 ? "1 pincode chosen" : `${String(count)} pincodes chosen`),
      serve: "Serve",
      stop: "Stop serving",
      clear: "Clear",
      serveCheck: (count: number, city: string) =>
        keptWhole(count === 1 ? `Serve 1 pincode in ${city}?` : `Serve ${String(count)} pincodes in ${city}?`),
      stopCheck: (count: number, city: string) =>
        keptWhole(
          count === 1 ? `Stop serving 1 pincode in ${city}?` : `Stop serving ${String(count)} pincodes in ${city}?`,
        ),
      /** Beneath the stop question: what stopping leaves in place. */
      stopLeaves: (visits: number, clients: number) =>
        visits === 0
          ? " Nothing is booked there."
          : ` ${String(visits)} booked ${visits === 1 ? "visit" : "visits"} for ${String(clients)} ${clients === 1 ? "client" : "clients"} stay booked.`,
    },
    upload: {
      title: "Upload",
      label: "Edited CSV",
      choose: "Choose a CSV",
      hint: "The file from Download CSV, edited. A new pincode needs its city.",
      /** What the file would change, pincode by pincode, before any of it is taken. */
      read: (changed: number) =>
        keptWhole(changed === 1 ? "1 pincode changes:" : `${String(changed)} pincodes change:`),
      columns: ["Pincode", "Area", "Now", "In the file"],
      state: (served: boolean, launch: string | null, neighbourhoods: string) => {
        const serving = served ? "Served" : "Not served";
        const line = launch === null ? serving : `${serving}, launch ${launch}`;
        return neighbourhoods.trim() === "" ? line : `${line}; ${neighbourhoods}`;
      },
      none: "No changes in the file.",
      /** Pincodes the file names that we do not hold yet, added from India Post's list before anything else. */
      adds: (count: number) =>
        keptWhole(
          count === 1 ? "1 new pincode, added not served:" : `${String(count)} new pincodes, added not served:`,
        ),
      addColumns: ["Pincode", "Area", "City"],
      /** A row with no area name, or one the API would not take: the area takes India Post's name until ops give one. */
      suggested: "India Post’s name",
      add: (count: number) => keptWhole(count === 1 ? "Add 1 pincode" : `Add ${String(count)} pincodes`),
      adding: "Adding…",
      added: (count: number, unlisted: readonly string[]) =>
        unlisted.length === 0
          ? `${String(count)} added.`
          : `${String(count)} added. Not in India Post’s list: ${unlisted.join(", ")}. Add those below.`,
      apply: "Save these changes",
      badDate: (pincode: string) => keptWhole(`${pincode}: write the date as 2026-10-01.`),
      badServed: (pincode: string) => keptWhole(`${pincode}: served must be yes or no.`),
      badHeader: "Not the file from Download CSV. Download it again.",
    },
    download: "Download CSV",
    downloadName: "service-area.csv",
    errors: {
      not_permitted: NOT_PERMITTED,
      no_service_area: "At least one pincode must stay served.",
      launch_in_future: "Launch dates must be today or earlier.",
      no_technician: "No technician there yet. Add one, or end one’s training, in Technicians.",
      not_ready:
        "Not ready: no one here is trained to fit, or there’s no stockroom. An Admin can launch with a reason.",
      /** A pincode we do not hold: one is added below, never by the file. */
      invalid_request: "Unknown pincode. Add it first.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
} as const;

/** The Waitlist: who waits in each pincode, the longest wait first. */
export const waitlist = {
  /** Beside the page's title: everyone waiting, "and more" where the list holds only the first. */
  waitingCount: (count: number, more: boolean) => keptWhole(`${quantity(count)}${more ? "+" : ""} waiting`),
  columns: ["Pincode", "Area", "City", "Waiting", "Oldest", "Referred", "Opted in"],
  narrow: "Filter the waitlist",
  /** A pincode the service area does not hold, which is added before it is marked live. */
  notHeld: "Not in service area",
  /** Those who gave a city alone: what their row says, and the button's whole name. */
  noPincode: "No pincode",
  who: (place: string) => keptWhole(`No pincode, ${place}: see who is waiting`),
  /** Their names, beside the list. */
  people: {
    sub: "No pincode given",
    added: (isLead: boolean, day: string) => `${isLead ? "Lead" : "Client"} · Added ${day}`,
    optedIn: "Opted in",
    noConsent: "No consent",
  },
  /** A pincode we already come to. Our words: the board draws only those waiting. */
  live: "Live",
  choose: (pincode: string, area: string) => keptWhole(`Mark ${pincode} live, ${area}`),
  /**
   * A pincode served without its waitlist being told, as the
   * Settings screen served them until it launched them too. Choosing
   * it asks who is still to be told.
   */
  tell: (pincode: string, area: string) => keptWhole(`Tell those waiting in ${pincode}, ${area}`),
  /** Choosing a pincode the service area does not hold. */
  add: (pincode: string) => keptWhole(`Add ${pincode}, then mark live`),
  // The board draws no empty waitlist.
  empty: "No one waiting.",
  // The table lists the two hundred pincodes that have waited longest.
  more: "Showing the longest waits only.",
  /** The board's launch sends today; the API takes the day a technician started coming. */
  date: "Launch date",
  rename: "Rename",
} as const;
