// The dispatch board's words: the week, a move and its reason, a block's drawer.

import { distance } from "@maneman/web-kit/figures";
import { changed, FAILED, hoursAndMinutes, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { areaWhole, keptWhole } from "@maneman/web-kit/kept-whole";

export const dispatch = {
  title: "Dispatch",
  /** Beside the title, as the board heads the week: "19 to 25 Sep". */
  week: (from: string, to: string) => keptWhole(`${from} to ${to}`),
  /** A block's state, where it is no longer simply booked: drawn on the block itself. */
  chips: { completed: "Done", terminated: "Not done", proposal: "Move proposed", proposed: "Proposed" },
  /** The key beneath the board: a block's edge by its kind of visit. */
  legend: { service: "Consultation or service", replacement: "Replacement", fit: "First fit", ghost: "Move proposed" },
  /** A job with neither a client nor a kind on it, which a title still has to name. */
  unnamed: "this visit",
  /** A day's head: how much of its working technicians' time is booked. */
  util: (percent: number) => keptWhole(`${String(percent)}% booked`),
  /**
   * The board letters 92 and 88 per cent in brass and leaves 67 and
   * below quiet, so the peak reads without a chart. It writes no line, and this
   * is where we have drawn it.
   */
  peak: 80,
  /** What the brass says, for a screen reader. */
  peakDay: "peak day",
  /** A block's second line, as the board writes it: "Sec 65 · service". */
  types: {
    consultation: "consult",
    first_fit: "first fit",
    service: "service",
    replacement: "replace",
  },
  /** A consultation and fit in one visit, in short, on a block's second line. */
  oneVisitShort: "consult and first fit",
  /** The same four, named in full, as the drawer and the tray head a job. */
  typeNames: {
    consultation: "Consultation",
    first_fit: "First fit",
    service: "Service visit",
    replacement: "Replacement",
  },
  /** The board's visits by kind, a chip each, a consultation and fit in one visit a kind of its own. */
  kinds: {
    label: "Visit type",
    all: "All types",
    service: "Service visit",
    consultation: "Consultation",
    one_visit: "Consultation and first fit",
    first_fit: "First fit",
    replacement: "Replacement",
    none: "No visits of this type here.",
  },
  windows: { morning: "morning", afternoon: "afternoon", evening: "evening" },
  /**
   * The week and the city the board shows, and a way to find a row among many.
   * The board letters the city in the header ("Gurgaon") and draws no control;
   * the brief asks for "a city and week picker", so they sit in a row
   * above the grid (docs/fidelity-method.md).
   */
  tools: {
    label: "Find on the board",
    previous: "Previous week",
    next: "Next week",
    previousDay: "Previous day",
    nextDay: "Next day",
    /** The key to the day's visits, read to a screen reader. */
    key: "Key",
    city: "City",
    /** A technician's name or zone, or a visit's client, area or pincode. */
    find: "Find a technician, client or area",
    // The board draws no search, and so no search that finds nothing.
    nothingFound: (text: string) => keptWhole(`Nothing this week matches “${text}”.`),
  },
  /** The board's day along the hours, which it opens on, and its week of cards. */
  views: { label: "View", day: "Day", week: "Week", technician: "Technician" },
  day: {
    choose: "Day",
    /** The timeline's name for a screen reader: "Visits on Thu 24 Sep". */
    label: (date: string) => keptWhole(`Visits on ${date}`),
    /** Where the technician last got to, from their phone: "Arrived at Rohit Malhotra", or "Arrived" for no client. */
    at: {
      arrived: (client: string | null) => keptWhole(client === null ? "Arrived" : `Arrived at ${client}`),
      started: (client: string | null) => keptWhole(client === null ? "Started" : `Started at ${client}`),
      closed: (client: string | null) => keptWhole(client === null ? "Done" : `Done at ${client}`),
    },
    /** A start the job in hand could take, which places it there: "11:30 am", read as "Place at 11:30 am with Imran". */
    placeLabel: (time: string, technician: string) => keptWhole(`Place at ${time} with ${technician}`),
    /** Beneath a technician's name: where they work, their visits and the hours booked, "Sec 40–65 · 4 visits · 6 h booked". */
    rowMeta: (zone: string | null, visits: number, minutes: number) =>
      keptWhole(
        [
          zone,
          `${String(visits)} ${visits === 1 ? "visit" : "visits"}`,
          `${String(Number((minutes / 60).toFixed(1)))} h\u00a0booked`,
        ]
          .filter((part) => part !== null)
          .join(" · "),
      ),
    /** The drive to a visit, from the technician's visit before or their home: "24 min drive". */
    drive: (minutes: number) => keptWhole(`${String(minutes)} min drive`),
    /** A visit past its start with nobody there yet. */
    late: "Running late",
    /** On a phone, over one technician's visits: "Imran Qureshi · 4 visits". */
    phoneHead: (name: string, visits: number) =>
      keptWhole(`${name} · ${String(visits)} ${visits === 1 ? "visit" : "visits"}`),
    /** Beneath the row of visits nobody is on: how many. */
    nobodyMeta: (visits: number) => keptWhole(`${String(visits)} ${visits === 1 ? "visit" : "visits"}`),
    /** Beside the title: the day's visits, the technicians working, and those with nobody on them. */
    sub: (visits: number, working: number, nobody: number) =>
      [
        `${String(visits)} ${visits === 1 ? "visit" : "visits"}`,
        `${String(working)} ${working === 1 ? "technician" : "technicians"} working`,
        ...(nobody === 0 ? [] : [`${String(nobody)} without a technician`]),
      ].join(" · "),
  },
  board: {
    /** A block, for whoever is reading with a screen reader or moving by keyboard. */
    block: (job: string, date: string, time: string) => keptWhole(`${job}, ${date}, ${time}`),
    /** What a block's outline says while the search finds it. */
    found: (block: string) => keptWhole(`${block}, matches the search`),
    /** A block for a visit already done, which stays where it was worked and cannot be moved. */
    doneBlock: (job: string, date: string, time: string) => keptWhole(`${job}, ${date}, ${time}, done`),
    /** How far the technician has got, from their phone. A visit they have begun stays where it is. */
    begun: { arrived: "Arrived", started: "Started", closed: "Closed" },
    begunBlock: (job: string, date: string, time: string, begun: string) =>
      keptWhole(`${job}, ${date}, ${time}, ${begun.toLowerCase()}`),
    /** Where a proposed move would take a visit, until the client answers. */
    ghost: (job: string, date: string, time: string) => keptWhole(`${job}, proposed for ${date}, ${time}`),
    /** The board draws no board without technicians. */
    empty: "No technicians on this board.",
    /** A day ops recorded leave on: no job can be dropped there, and none is offered (ADR 0062). */
    away: "Away",
    /** A technician in training, the whole day: they take no visits till it ends. */
    training: "Training, not taking visits",
    /** The week's cell and the name's line for a technician in training. */
    trainingShort: "Training",
    trainingLabel: (technician: string) => keptWhole(`${technician} is in training, not taking visits`),
    /** Beside a trainee's name on the week: "In training until Tue 23 Sep". */
    inTraining: (day: string) => keptWhole(`In training until ${day}`),
    awayLabel: (technician: string, date: string) => keptWhole(`${technician} is away on ${date}`),
    /** Leave over part of a day: "Away 2–5 pm". */
    awayFor: (hours: string) => keptWhole(`Away ${hours}`),
    awayForLabel: (technician: string, date: string, hours: string) =>
      keptWhole(`${technician} is away ${hours} on ${date}`),
    /** Leave recorded over jobs already booked moves none of them; ops do. */
    stranded: (visits: number) => keptWhole(`Away · ${String(visits)} ${visits === 1 ? "visit" : "visits"} to move`),
    strandedLabel: (technician: string, date: string, visits: number) =>
      keptWhole(
        `${technician} is away on ${date}, with ${String(visits)} ${visits === 1 ? "visit" : "visits"} still to move`,
      ),
  },
  tray: {
    title: "Unassigned",
    /**
     * The window the client picked. The day is not recorded with it, so none is
     * written: "Asked · Sat, morning" would pair the offered day with the asked
     * window (ADR 0063).
     */
    asked: (window: string) => keptWhole(`Asked for the ${window}`),
    offered: (when: string) => keptWhole(`Offered ${when}`),
    /** No Request behind the visit recorded a window, so there is nothing to compare. */
    notAsked: "No time asked for",
    /** The brief's "referral source": who invited the client, where someone did. */
    referred: (name: string) => keptWhole(`Referred by ${name}`),
    // A job still on a technician who was switched off, which no board draws.
    was: (name: string) => keptWhole(`Was ${name}’s, now switched off`),
  },
  /** Our words, all of them: letting a technician check in past the geofence, which no board draws. */
  letIn: {
    title: (technician: string) => keptWhole(`Allow ${technician} to check in`),
    reason: "Reason",
    confirm: "Allow check-in",
    sending: "Allowing…",
    done: (technician: string) => keptWhole(`${technician} can check in now. Ask them to tap I have arrived again.`),
    errors: {
      invalid_request: "Give a reason.",
      not_changeable: changed("Already checked in, or the visit is closed or cancelled."),
      not_found: changed("No longer on the board."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The drawer a block opens. */
  drawer: {
    /** What happened on the visit, a step a line, under its facts. */
    story: {
      title: "What happened",
      none: "Nothing yet. The technician hasn’t arrived.",
      steps: {
        check_in: "Arrived",
        start: "Started",
        before_photos: "Before photos taken",
        piece: "Hair system recorded",
        checklist: "Checklist ticked",
        consumables: "What was used recorded",
        after_photos: "After photos taken",
        outcome: "Closed",
      } as Readonly<Record<string, string | undefined>>,
      outcomes: { done: "done", partial: "partly done", no_show: "as a no-show" } as Readonly<
        Record<string, string | undefined>
      >,
      /** "Closed, done", "Arrived": a step, and on the last how the visit ended. */
      step: (step: string, outcome: string | undefined) =>
        keptWhole(outcome === undefined ? step : `${step}, ${outcome}`),
      photos: "See the photographs",
      /** What the technician wrote at the door on a no-show, as they wrote it. */
      doorNote: (note: string) => keptWhole(`“${note}”`),
      doorPhoto: "Door photo in Charges",
      /**
       * A one visit's hair system, sent to the client to approve and pay for in their app before the fit
       * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md), and where it stands, before the sign-off's line.
       */
      fitApproval: {
        /** "Sent to the client to approve: Mane Man Natural". */
        sent: (product: string) => keptWhole(`Sent to the client to approve: ${product}`),
        notThisOne: "Client wants another hair system",
        /** "Paid 1:42 pm". */
        paid: (time: string | null) => keptWhole(time === null ? "Paid" : `Paid ${time}`),
        refunded: "Refunded: not fitted",
        /** Given back after the fit was made. */
        refundedFitted: "Refunded",
        free: "No charge",
      },
      /** The client's sign-off of the fit (docs/decisions/0254-client-signs-off-the-fit.md), as the story's last line. */
      signOff: {
        asked: "Sign-off asked, waiting for the client",
        /** "Flagged by the client: “The left edge lifts”". */
        flagged: (text: string) =>
          keptWhole(text === "" ? "Flagged by the client" : `Flagged by the client: “${text}”`),
        /** "Signed off by the client, 1:42 pm", each part it has. */
        signed: (parts: readonly string[]) => ["Signed off by the client", ...parts].join(", "),
        /** "after flagging “The left edge lifts”", where the client flagged before they signed. */
        flaggedFirst: (text: string) => keptWhole(`after flagging “${text}”`),
        /** "Closed without sign-off: “Client in a hurry”". */
        declined: (reason: string) => keptWhole(`Closed without sign-off: “${reason}”`),
      },
      /** A landed step ops send back to the technician, with why; their phone opens it again (ADR 0246). */
      sendBack: {
        action: "Send back",
        /** Beneath a step sent back and not yet done again: why, as ops wrote it. */
        sent: (reason: string) => keptWhole(`Sent back: ${reason}`),
        reason: "What to fix",
        needsReason: "Say what to fix to send it back.",
        confirm: "Send back",
        sending: "Sending back…",
        errors: {
          invalid_request: "Say what to fix.",
          not_changeable: changed("Sent back already, or not done yet."),
          not_found: changed("No longer on the board."),
          not_permitted: NOT_PERMITTED,
          offline: OFFLINE,
          unconfirmed: UNCONFIRMED,
          unknown: FAILED,
        },
      },
    },
    /** The way past the geofence, for a visit today they have not checked in to. */
    letIn: "Allow check-in",
    /** A move to another day the client is asked to confirm: the visit is still here until they do. */
    proposal: (name: string, when: string) => keptWhole(`Waiting for ${name} to confirm ${when}.`),
    withdraw: "Withdraw",
    /** Beneath the name: "Fri 19 Sep · 12 to 4 pm · Imran Qureshi". */
    when: (date: string, time: string, technician: string) => keptWhole(`${date} · ${time} · ${technician}`),
    /** A technician the evening's re-plan may still change (docs/decisions/0290-allotted-the-evening-before.md). */
    draft: (technician: string) => keptWhole(`${technician}\u00a0·\u00a0draft`),
    // at_visit: a consultation and fit in one visit, paid once fitted (ADR 0105), or a visit paid by UPI there.
    /** The badge at the drawer's head: never an amount (ADR 0025, item 33). */
    badges: { prepaid: "Prepaid", credit: "Free visit", free: "No charge", at_visit: "Pays at the visit" },
    // The board draws no Service row; it names a first fit's hair system, say.
    rows: {
      type: "Type",
      // A visit that records no type, its length alone.
      length: "Length",
      service: "Service",
      area: "Area",
      drive: "Drive",
      state: "Status",
      referred: "Referred by",
      // The board draws no note; the technician reads it on the client's card.
      note: "Client’s note",
    },
    /** "Service visit · 1 h 30 min": the time it holds on the board. */
    type: (name: string, minutes: number) => keptWhole(`${name} · ${hoursAndMinutes(minutes)}`),
    /** "Sector 65 · 122018": the area the visit's pincode is in, and the pincode. */
    area: (area: string, pincode: string | null) =>
      keptWhole(pincode === null ? areaWhole(area) : `${areaWhole(area)} · ${pincode}`),
    /** The drive to it: "24 min". */
    drive: (minutes: number) => keptWhole(`${String(minutes)} min`),
    // The board draws a scheduled visit only, and names no state.
    states: {
      scheduled: "Scheduled",
      dispatched: "Sent to technician",
      in_progress: "In progress",
      completed: "Done",
      cancelled: "Cancelled",
      terminated: "Not done",
      other: "Other",
    },
    /** The State row once the technician's phone says they have begun. */
    begun: {
      arrived: "Technician arrived",
      started: "Technician started",
      closed: "Closed by technician",
    },
    /** A visit the technician has started or closed has no move. */
    stays: "In progress. Can’t be moved.",
    /** The warning before ops move a visit the technician has checked in at. */
    checkedIn: (technician: string) =>
      keptWhole(`${technician} has checked in. Moving clears it, and they check in again at the new time.`),
    moveAnyway: "Move anyway",
    /** The drawer's two buttons: "WhatsApp Rohit" and "Open client". */
    whatsapp: (firstName: string) => keptWhole(`WhatsApp ${firstName}`),
    call: (firstName: string) => keptWhole(`Call ${firstName}`),
    /** Who could take a visit nobody is on, and the way to put it on the one chosen. */
    suggest: {
      title: "Free to take it",
      free: (time: string) => keptWhole(`free at ${time}`),
      away: (distance: string) => keptWhole(`${distance} away`),
      assign: (name: string) => keptWhole(`Assign ${name}`),
      none: "No one is free that day.",
    },
    /** A move the client has not heard of, and why, which ops tell them of by phone (ADR 0069). */
    untold: {
      no_consent: (when: string, mobile: string) =>
        keptWhole(`Not told of the move to ${when}: not opted in to WhatsApp. Call ${mobile}, then record it.`),
      not_sent: (when: string, mobile: string) =>
        keptWhole(`Not told of the move to ${when}: WhatsApp failed. Call ${mobile}, then record it.`),
    },
    /** The keyboard way to do what the drag does; the board draws the drag alone. */
    move: "Move visit",
    /** The same for a job in the tray, whose drawer the board does not draw. */
    assign: "Assign to a technician",
    /** A visit ops cancel for the client, or close by hand once its technician's phone was lost. */
    cancel: "Cancel visit",
    closeByHand: "Close the visit",
  },
  /** The reason a move must carry, asked for before anything is written. */
  move: {
    /** "Move Rohit M. to Sandeep Yadav". */
    title: (job: string, technician: string) => keptWhole(`Move ${job} to ${technician}`),
    /** "Fri 19 Sep, afternoon → Sat 20 Sep, morning". */
    fromTo: (from: string, to: string) => keptWhole(`${from} → ${to}`),
    /** The tray's jobs have no technician yet, so there is nothing to move them from. */
    to: (to: string) => keptWhole(`To ${to}`),
    /** Another technician, at the time it stood. */
    stays: (at: string) => keptWhole(`Same time, ${at}`),
    start: "Start",
    legend: "Reason",
    /**
     * The design's five, in its order (src/policy/dispatch.ts), less "Skill needed · first fit certified": no
     * technician's skills are recorded, so nothing would stand behind it.
     */
    reasons: [
      { reason: "technician_unavailable", label: "Technician unavailable" },
      { reason: "client_asked", label: "Client asked" },
      { reason: "zone_rebalance", label: "Zone rebalance" },
      { reason: "running_over", label: "Earlier visit running over" },
    ],
    /** The board's line, for a client who agreed to WhatsApp about their visits. */
    note: (job: string) => keptWhole(`${job} gets the new time on WhatsApp.`),
    /** One who has not; the move goes to the Tasks board until ops say they called. */
    call: (name: string, mobile: string) =>
      keptWhole(`${name} isn’t on WhatsApp updates. Call ${mobile} with the new time.`),
    /** After the line, where the visit was paid for: prepaid, or with the client's credit. */
    carries: "Their payment carries over.",
    /** A change of technician alone leaves the client's time as it was. */
    sameTime: (job: string) => keptWhole(`${job} keeps the same time. No message sent.`),
    /** A client erased: nobody is left to tell. */
    noClient: "No client to notify.",
    /**
     * The board's extra line inside the notice the visit was sold under, which the board writes as 24 hours. The
     * client keeps the free change they had: their own change counts from the time before we moved it (ADR 0096).
     */
    soon: (hours: number) =>
      keptWhole(
        `The visit is less than ${String(hours)} hours away, but the client pays nothing for the change, as we moved it.`,
      ),
    /** A move of a visit the technician had checked in at, chosen after the drawer's warning. */
    checkInCleared: "The check-in is cleared. They check in again at the new time.",
    /** A move onto a day ops blacked out goes only with a reason, kept with the move. */
    blackout: (date: string) => keptWhole(`${date} is a closed day. Give a reason.`),
    blackoutReason: "Reason",
    /**
     * A client's visit to another day, for a reason other than theirs: they are asked, and the visit stays put until
     * they accept (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md).
     */
    ask: (job: string) => keptWhole(`We’ll ask ${job} on WhatsApp. It moves when they accept.`),
    askCall: (name: string, mobile: string) =>
      keptWhole(`${name} isn’t on WhatsApp updates. Call ${mobile}, and move it once they agree.`),
    askSend: (job: string) => keptWhole(`Ask ${job} to confirm`),
    asking: "Asking…",
    send: "Move and notify",
    /** The same button where nothing goes to the client, so it does not promise a message. */
    sendQuietly: "Move",
    sending: "Moving…",
  },
  /** Book a visit from the head: the client found first, then their own booking panel. */
  book: { title: "Book a visit", erased: "This client was erased, so no visit can be booked for them." },
  /** A day on the road, opened from a column's head (ADR 0120). */
  routes: {
    open: "Routes",
    /** The button's whole name, since each column has one. */
    openLabel: (day: string) => keptWhole(`Routes for ${day}`),
    title: (day: string) => keptWhole(`Routes · ${day}`),
    mapAlt: (day: string) => `Map of each technician’s route on ${day}`,
    loading: "Loading…",
    none: "No visits this day.",
    driveTimes: { off: "Drive times are off.", unavailable: "Some drive times are unavailable." },
    noPin: "no pin",
    drive: (minutes: number, km: number) => keptWhole(`${String(minutes)} min · ${distance(km * 1000)}`),
    /** A drive longer than the gap between two visits. */
    tight: (minutes: number, gap: number) =>
      keptWhole(`${String(minutes)} min drive, ${String(Math.max(gap, 0))} min gap`),
  },
  /** Choosing where a job lands: a technician's day from the list, then a start. */
  landing: {
    /** The bar above the board while a job is in hand, with the slot-size hint the brief asks for. */
    moving: (job: string, size: string) => keptWhole(`Moving ${job}, ${size}.`),
    /** "a first fit, 3 h". */
    size: (type: string, minutes: number) => keptWhole(`${type}, ${hoursAndMinutes(minutes)}`),
    /** While the board asks where the job would fit. */
    checking: "Finding space…",
    /** Where it can go: a technician's day with room. */
    list: "Move to",
    listPrompt: "A technician and day",
    /** A day's first free start: "from 9:30 am". */
    from: (time: string) => keptWhole(`from ${time}`),
    /** With how far the job is from that technician's nearest other visit that day, where known. */
    listOption: (technician: string, date: string, from: string, km: number | null) =>
      [technician, date, from, km === null ? null : distance(km * 1000)].filter(Boolean).join(" · "),
    listGo: "Choose",
    // A week with nowhere the job fits.
    nowhere: "No room this week.",
    stop: "Stop moving",
    /** What happened, from the move's own answer: a message is claimed only where one was queued. */
    moved: {
      messaged: (job: string) => keptWhole(`Moved. ${job} gets the new time on WhatsApp.`),
      call: (name: string, mobile: string) =>
        keptWhole(`Moved. ${name} isn’t on WhatsApp updates: call ${mobile} with the new time.`),
      unchanged: (job: string, technician: string) => keptWhole(`${job} is now with ${technician}. Same time.`),
      noClient: (job: string) => keptWhole(`${job} moved. No client to notify.`),
    },
    /** A client asked to confirm a move to another day: on WhatsApp, or by ops' call. */
    asked: {
      messaged: (job: string, when: string) => keptWhole(`Asked ${job} on WhatsApp to confirm ${when}.`),
      call: (name: string, mobile: string, when: string) =>
        keptWhole(`Call ${name} on ${mobile} to ask about ${when}.`),
    },
    withdrawn: (job: string) => keptWhole(`Withdrawn. ${job} stays as booked.`),
    /** Why a move could not be taken back; the board is read again either way. */
    withdrawErrors: {
      not_permitted: NOT_PERMITTED,
      not_found: "Already answered or taken back.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: "Couldn’t withdraw. Try again.",
    },
    /** The button that closes the call's task, beside the line that asks for the call. */
    told: "Told by phone",
    toldDone: (name: string) => keptWhole(`Recorded: ${name} told by phone.`),
    /** A visit ops cancelled, or closed by hand, from its drawer. */
    cancelled: (job: string) => keptWhole(`${job}’s visit cancelled.`),
    closedByHand: (job: string) => keptWhole(`${job}’s visit closed.`),
    // The board draws no way past the geofence.
    letIn: (technician: string, job: string) => keptWhole(`${technician} can check in to ${job}’s visit now.`),
    /**
     * A refusal names the technician and the time it asked for: the check runs
     * before anything is written (ADR 0034), and the API answers with the code alone.
     */
    clash: (technician: string, date: string, time: string) =>
      keptWhole(`${technician} already has a job on ${date}, ${time}.`),
    /** Leave is named as leave, so ops know the day is off rather than merely full. */
    onLeave: (technician: string, date: string) => keptWhole(`${technician} is away on ${date}.`),
    /** A technician never takes two of a client's visits in a row (ADR 0111). */
    backToBack: (technician: string) =>
      keptWhole(`${technician} has this client’s visit just before or after. Choose someone else.`),
    /** A move lands only at a start still ahead. */
    pastDay: (date: string) => keptWhole(`${date} has passed. Choose a later day.`),
    windowPassed: (date: string, time: string) => keptWhole(`Too late for ${date}, ${time}. Choose a later time.`),
    /** The day was blacked out after the board offered it; picking it again asks for the reason. */
    blackout: (date: string) => keptWhole(`${date} is a closed day. Choose it again to give a reason.`),
    /** Nothing holds the time, but the technician's day has no room for the visit there, with its drives. */
    doesNotFit: (type: string, technician: string, date: string, time: string) =>
      keptWhole(`${type}: no room in ${technician}’s day at ${time} on ${date}.`),
    /** Another ops user moved the job while this one was choosing. */
    superseded: (job: string, where: string) => keptWhole(`${job} was just moved by someone else. It’s now ${where}.`),
    supersededWhere: (technician: string, date: string, time: string) =>
      keptWhole(`with ${technician}, ${date}, ${time}`),
    /** The job has left this week, or the city asked for, since. */
    supersededGone: "off this board",
    /** Another ops user's move of the same job is still being written. */
    beingMoved: (job: string) => keptWhole(`Someone else is moving ${job} right now.`),
    /** A visit goes only to a technician in its own city; one with no city yet takes none (ADR 0117). */
    otherCity: (technician: string) => keptWhole(`${technician} doesn’t work in this visit’s city.`),
    /** A first fit or a replacement goes only to a technician trained to fit (ADR 0119). */
    notTrained: (technician: string) => keptWhole(`${technician} isn’t trained to fit.`),
    inTraining: (technician: string) => keptWhole(`${technician} is still in training.`),
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "That move isn’t possible. Choose another technician or time.",
      not_found: "This visit no longer exists.",
      /** The technician began the visit after the board was read. */
      in_progress: "The technician has started this visit. It can’t be moved.",
      ask_the_client: "Another day needs the client’s OK. If you have it, choose Client asked.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    /** Why the call's record did not go through. */
    toldErrors: {
      not_permitted: NOT_PERMITTED,
      not_found: "Already marked as told.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
    /** A link asked for a visit this board does not hold. */
    notOnBoard: "That visit isn’t on this board.",
  },
} as const;
