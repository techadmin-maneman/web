// A client's page, and finding one (board B): their visits, pieces, consents, payments, photos and profile.

import { quantity } from "@maneman/web-kit/figures";
import type { DENSITIES } from "@maneman/web-kit/hair-profile";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, RAZORPAY_DOWN, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { PATCH_NAMES } from "@rules/config/patch-kinds.ts";

export const clients = {
  title: "Clients",
  /** A client's page whose link names nobody. */
  missing: "No client at this link.",
  /** A cell with nothing in it, written as the design's tables write a gap. */
  unknown: "—",
  /**
   * The board opens on a client page and draws no way of reaching
   * one. What ops type is sent in the request body, never in a path or a query
   * string, so a number stays out of URLs, referrers and logs.
   */
  find: {
    label: "Name or number",
    submit: "Find",
    finding: "Looking…",
    /** The matches, by name, each a way to the client's page. */
    found: "Clients",
    none: (text: string) => keptWhole(`No match for “${text}”.`),
    more: "Too many matches. Narrow the search.",
    /** Beside each match, so two of one name can be told apart. */
    nextVisit: (when: string) => keptWhole(`Next visit ${when}`),
    underWay: "Visit under way",
    noVisit: "No visit booked",
    /** The clients opened this session, offered before anything is searched for. */
    recent: "Recently opened",
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "Type 2+ letters of a name, or 4+ digits.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** Not drawn: every client, beneath the search, narrowed by where they stand and city. */
  list: {
    title: "All clients",
    /** The toolbar above the list, as a screen reader names it. */
    narrow: "Find and narrow clients",
    name: "Client",
    mobile: "Mobile",
    view: "Show",
    /** The list's views, as the prototype writes them. */
    views: {
      lead: "Leads",
      booked: "Visit booked",
      fitted: "Fitted",
      nothing_booked: "Nothing booked",
      needs: "Needs something",
    },
    city: "City",
    noCity: "Not known",
    nextVisit: "Next visit",
    stage: "Stage",
    needs: "Needs",
    /** Beside the title, as the prototype writes it: "4,603 clients · 312 fitted". Needs something counts the rest. */
    sub: (all: number, fitted: number) =>
      keptWhole(`${quantity(all)} ${all === 1 ? "client" : "clients"} · ${quantity(fitted)} fitted`),
    /** "51–100 of 4,603". */
    range: (first: number, last: number, total: number) =>
      keptWhole(`${quantity(first)}–${quantity(last)} of ${quantity(total)}`),
    underWay: "Under way",
    noVisit: "None booked",
    /** A visit whose day has passed and is not yet closed: not a next visit, one to close. */
    overdue: (day: string) => keptWhole(`Overdue since ${day}`),
    none: "No clients match.",
    /** Before the first client is added. */
    noneYet: "No clients yet.",
    previous: "Previous",
    next: "Next",
    page: (page: number) => keptWhole(`Page ${String(page)}`),
  },
  /**
   * The line beneath the name. The board draws five: tier, status, the usual
   * technician, credits and when a replacement is due. Nothing records a tier
   * or a usual technician (docs/fidelity-method.md); the replacement date is
   * the piece in wear's, as a month, exactly as the board writes it. The
   * mobile is ours: the board draws a WhatsApp button and no number to call.
   */
  meta: {
    state: "Status",
    city: "City",
    package: "Package",
    nextVisit: "Next visit",
    since: "Client since",
    spent: "Paid to date",
    credits: "Free service visits",
    replacement: "Replacement due",
    mobile: "Mobile",
    // Who invited the client, and the invite's code beside their name: "Vikram Sethi (VSAB23)".
    invitedBy: "Invited by",
    inviteCode: (code: string) => keptWhole(`(${code})`),
  },
  /** The button beside the name, which opens a chat with the client. */
  whatsapp: "WhatsApp",
  whatsappLabel: (name: string) => keptWhole(`WhatsApp ${name}`),
  /** The number as a way to call, since a client who never agreed to WhatsApp is called. */
  callLabel: (name: string, mobile: string) =>
    keptWhole(name === mobile ? `Call ${mobile}` : `Call ${name} on ${mobile}`),
  /** How far along a client is, as the prototype writes it (docs/decisions/0307-the-people-rulings.md). */
  stages: { lead: "Lead", consulted: "Consulted", fitted: "Fitted", active: "Active" },
  /** In the stage's place for whoever Care marked so beside their chat. */
  notAClient: "Not a client",
  /** The line beneath a client's head, each stage by the visit that reaches it. */
  journey: {
    label: "Stage",
    steps: { lead: "Lead", consulted: "Consultation", fitted: "First fit", active: "Active" },
  },
  /** The head's free service visits, as the client's Home writes them: "2 · use by 3 Jan 2028". */
  creditLine: (visits: number, expiry: string | null) =>
    keptWhole(expiry === null ? String(visits) : `${String(visits)} · use by ${expiry}`),
  /** At a glance, the hair system of a client wearing none, as the redesign writes it; their replace-by is a gap. */
  noPiece: "None fitted",
  /** A client fitted whose hair system was not recorded, so no replacement can be dated. */
  pieceNotRecorded: "Not recorded",
  /** A figure the head has nothing for yet. */
  noneYet: "None yet",
  /** A client's page's tabs, in the design's order: their visits first, what was done on the record last. */
  tabs: [
    { tab: "visits", label: "Visits" },
    { tab: "pieces", label: "Hair patches" },
    { tab: "payments", label: "Payments" },
    { tab: "messages", label: "Messages" },
    { tab: "referrals", label: "How they found us" },
    { tab: "consents", label: "Consents" },
    { tab: "photos", label: "Photos" },
    { tab: "history", label: "History" },
  ],
  /** The head's facts beneath the name, and a badge beside it once their replacement is past its day. */
  head: {
    /** "Client since 3 Dec 2026", the day they first booked. */
    since: (date: string) => keptWhole(`Client since ${date}`),
    /** Someone who has booked nothing yet: "Lead since 14 Dec 2026". */
    leadSince: (date: string) => keptWhole(`Lead since ${date}`),
    /** A number of theirs beside the one they sign in with. */
    second: (number: string) => keptWhole(`Second number ${number}`),
    /** Their Care person, last among the head's facts. */
    care: (who: string) => keptWhole(`Care: ${who}`),
    replacementLate: "Replacement overdue",
    call: "Call",
  },
  /** The four figures at the right of a client's page. */
  glance: {
    title: "At a glance",
    paid: "Paid to date",
    /** The visits done, apart from the Visits tab's count of those to come as well. */
    visits: "Visits done",
    hairSystem: "Hair patch",
    replaceBy: "Replace by",
    freeVisits: "Free visits left",
  },
  /** What waits on Tasks for the client, under the page's head, as a screen reader names the list. */
  openTasks: {
    title: "Open tasks",
  },
  /** Staff's notes on the client, under the head of their page, each with who wrote it and when. */
  notes: {
    title: "Notes",
    none: "None.",
    /** Add, in the card's head, named in full to a screen reader; the drawer it opens. */
    open: "Add",
    add: "Add a note",
    formTitle: "Add a note",
    addNote: "Add note",
    added: "Note added.",
    label: "Note",
    change: "Change",
    takeOff: "Take off",
    save: "Save",
    saving: "Saving…",
    /** "Priya · 12 Oct 2026" */
    by: (name: string, date: string) => keptWhole(`${name} · ${date}`),
    errors: {
      not_permitted: NOT_PERMITTED,
      superseded: changed("Someone changed this note first."),
      invalid_request: "Write the note first.",
      /** Said on the box an empty note was refused on. */
      body: "Write the note first.",
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /** The patch they wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md). */
  currentPatch: {
    title: "Current patch",
    none: "Not recorded yet.",
    change: "Change",
    kind: "Type",
    choose: "Choose",
    kinds: PATCH_NAMES,
    fitted: "Fitted",
    ends: "Ends",
    notKnown: "Not known",
    call: "Care call",
    /** In the place of the day Care call. */
    stopped: "Asked us not to",
    stop: "They asked us not to call about it",
    save: "Save",
    saving: "Saving…",
    saved: "Current patch saved.",
    errors: {
      not_permitted: NOT_PERMITTED,
      kind: "Choose a type.",
      fitted_month: "Pick a month.",
      ends_month: "It can’t end before it was fitted.",
      /** Either month, only part typed. */
      part: "Pick a month.",
      not_found: changed("We’ve fitted them since, or they’re gone."),
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  alerts: {
    title: "Alerts for technicians",
    none: "None.",
    /** Add, in the card's head, named in full to a screen reader; the drawer it opens. */
    open: "Add",
    add: "Add an alert",
    formTitle: "Add an alert for technicians",
    label: "Alert",
    takeOff: "Take off",
    save: "Add alert",
    saving: "Adding…",
    added: "Alert added.",
    /** "Priya · 12 Oct 2026", or "Imran at a visit · 12 Oct 2026" */
    by: (name: string, date: string) => keptWhole(`${name} · ${date}`),
    atVisit: (name: string) => keptWhole(`${name} at a visit`),
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "Write the alert first.",
      /** Said on the box an empty alert was refused on. */
      body: "Write the alert first.",
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  failed: "Couldn’t load this client.",
  /*
   * Our words, all of them: the board draws a Visits tab and nothing in it. It
   * is the record's own address and visits, which the page already holds, and
   * the form to record an address the client gives ops on the phone, which
   * searches for their building and saves it (docs/decisions/0092-task-owners.md).
   */
  visits: {
    /** The bar that narrows them to a period, named aloud only. */
    narrow: "Narrow the visits",
    /** The client's note to the technician, under the visit it is on. */
    clientNote: (text: string) => keptWhole(`Their note: “${text}”`),
    /** Under a technician the evening's re-plan may still change. */
    draft: "Draft",
    address: "Visit address",
    noAddress: "No address yet.",
    access: "Access",
    // The address a client gave ops on the phone, which no board draws.
    landmark: "Landmark",
    givenToOps: "Given on the phone",
    /** "To priya@maneman.in, 28 Sep 2026". */
    givenTo: (who: string, when: string) => keptWhole(`To ${who}, ${when}`),
    /** "Closed without a follow-up by priya@maneman.in, 28 Sep 2026", and ops' reason after it. */
    closedWithout: (who: string, when: string) => keptWhole(`Closed without follow-up by ${who}, ${when}`),
    notFitted: (reason: string) => keptWhole(`Not fitted · ${reason}`),
    cannotService: "Can’t be serviced",
    /** Why the client is not going ahead after a closed consultation (docs/decisions/0149-lost-reasons.md). */
    lostReason: {
      label: "Why not going ahead",
      // The list's first choice, no reason kept: the client's yes where the technician heard it.
      goingAhead: "Going ahead",
      notSaid: "Not said",
      kept: (reason: string) => keptWhole(`Not going ahead: ${reason}`),
      change: "Change why",
      errors: {
        invalid_request: changed("That reason is no longer listed."),
        not_found: changed("Not found."),
        not_permitted: NOT_PERMITTED,
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    /** The form a member of staff saves an address a client gives them with, which the app's own save follows. */
    given: {
      open: "Add an address",
      change: "Replace address",
      title: "Address given by phone",
      building: {
        label: "Building",
        unavailable: "Search is unavailable. Type the address below.",
        found: (count: number) => keptWhole(count === 1 ? "1 building found" : `${String(count)} buildings found`),
        // Google asks for their name against suggestions shown without a map.
        attribution: "Google Maps",
      },
      flat: "Flat or house number",
      floor: "Floor (optional)",
      tower: "Tower or block (optional)",
      line1: "Building, society or street",
      line2: "Street (optional)",
      landmark: "Landmark (optional)",
      locality: "Sector or area",
      city: "City",
      pincode: "Pincode",
      accessNotes: "Access notes (optional)",
      invalid: "Add the flat, building or street, area, city and a 6-digit pincode.",
      save: "Save address",
      saving: "Saving…",
      saved: "Address saved.",
      failed: FAILED,
    },
    upcoming: "To come",
    /** Visits whose day has passed and nobody has closed: each waits to be closed by hand. */
    overdue: "Overdue",
    past: "Done",
    columns: ["Date", "Visit", "Technician", "Time", "Status"],
    /** The column of a visit's own buttons, named aloud only. */
    actionsColumn: "Change",
    onBoard: "Move",
    /** The link's whole name, since every row's says the same: it opens the visit on the board, where it moves. */
    onBoardLabel: (visit: string) => keptWhole(`Move the visit of ${visit} on the board`),
    /**
     * A discount code on a visit, which no board draws (docs/decisions/0108-discount-codes.md).
     * Entered or taken off only while the visit is not paid for or invoiced.
     */
    code: {
      none: "None",
      /**
       * Beneath the visit, with no column to name it: "Code TENOFF, Rs. 1,234 off", what it takes off before GST, once
       * the visit's price is known.
       */
      applied: (code: string, off: string | null) =>
        keptWhole(off === null ? `Code ${code}` : `Code ${code}, ${off} off`),
      givenBy: { client: "by the client", technician: "by the technician", ops: "by ops" },
      /** A one visit's code the client typed when booking on the site, which "Enter a code" starts from. */
      requested: (code: string) => keptWhole(`Client entered code ${code} when booking`),
      enter: "Enter a code",
      drawerTitle: (visit: string) => keptWhole(`Discount code · visit of ${visit}`),
      /** The button's whole name, since every row's says the same. */
      enterLabel: (visit: string) => keptWhole(`Enter a discount code on the visit of ${visit}`),
      label: "Discount code",
      apply: "Apply",
      applying: "Applying…",
      remove: "Remove",
      removeLabel: (visit: string) => keptWhole(`Take the discount code off the visit of ${visit}`),
      removing: "Removing…",
      errors: {
        not_permitted: NOT_PERMITTED,
        code_not_applicable: "That code doesn’t apply to this visit.",
        code_off: "That code is switched off.",
        already_discounted: "This visit already has a code.",
        price_settled: "Paid or invoiced. The code can’t change.",
        not_found: "Already removed.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    noUpcoming: "Nothing booked.",
    /** A client with no visit to come, on the Visits tab: what falls due next, and the free visits they hold. */
    nothingBooked: "Nothing booked",
    dueOn: (kind: string, date: string) => keptWhole(`${kind} due ${date}.`),
    freeLeft: (visits: number) =>
      keptWhole(
        visits === 0 ? "No free visits left." : `${String(visits)} free ${visits === 1 ? "visit" : "visits"} left.`,
      ),
    bookKind: (kind: string) => keptWhole(`Book a ${kind.toLowerCase()}`),
    noPast: "No past visits.",
    /** A booking that refunded its payment by itself, which no board draws. The client is told. */
    autoRefunds: {
      title: "Refunded bookings",
      /** "Service visit, 24 Sep 2027 · Rs. 1,234". */
      what: (visit: string, date: string, amount: string | null) =>
        keptWhole(amount === null ? `${visit}, ${date}` : `${visit}, ${date} · ${amount}`),
      /** "Refunded automatically on 22 Sep 2027: paid after the hold lapsed." */
      why: (when: string, reason: string) => keptWhole(`Auto-refunded on ${when}: ${reason}.`),
      reasons: {
        lapsed: "paid after the hold expired",
        not_movable: "the visit could no longer be moved",
      },
    },
    /**
     * Our words, all of them: booking a visit for the client from the console, which no board draws. Every kind; a
     * paid visit goes out as a payment link, and is booked once the client pays, or, while online payment is off, is
     * booked at once and paid by UPI at the visit.
     */
    book: {
      open: "Book a visit",
      title: (name: string) => keptWhole(`Book a visit for ${name}`),
      /** Asked first, for someone who wrote to us and has given no name. */
      name: "Name",
      kind: "Visit",
      kinds: {
        consultation: "Consultation",
        one_visit: "Consultation and fit together",
        first_fit: "First fit",
        service: "Service visit",
        replacement: "Replacement",
      },
      service: "Service",
      hairSystem: "Hair patch",
      /** A first fit booked as other than the client's profile recommends. */
      notRecommended: (name: string) => keptWhole(`Their hair profile recommends ${name}.`),
      day: "Day",
      start: "Start",
      technician: "Technician",
      /** "Imran Qureshi · 12 min drive", the drive the visit adds to their day. */
      withDrive: (name: string, minutes: number) =>
        keptWhole(minutes <= 0 ? name : `${name} · ${String(minutes)} min drive`),
      anyone: "Anyone available",
      /** The day along the hours: who is free at each start, and the visits already on their day. */
      dayLabel: (date: string) => keptWhole(`Free starts on ${date}`),
      /** A start that picks that technician too: "11:30 am", read as "11:30 am with Imran Qureshi". */
      pickWith: (technician: string) => keptWhole(` with ${technician}`),
      earlier: "Earlier days",
      later: "Later days",
      noDays: "No one is free on these days.",
      code: "Discount code (optional)",
      /** What a visit may make good, free (docs/decisions/0192-free-remakes.md). */
      covers: "Free, to make good",
      chargeAsUsual: "Nothing: charge as usual",
      owed: {
        partial: (date: string) => keptWhole(`Left partly done ${date}`),
        recall: (piece: string | null) => keptWhole(`${piece ?? "Hair patch"}, recalled`),
        failed: (piece: string | null, date: string) => keptWhole(`${piece ?? "Hair patch"}, failed ${date}`),
      },
      /** "Replaces MM-ESS-0000061-R." */
      replaces: (piece: string) => keptWhole(`Replaces ${piece}.`),
      pays: {
        covered: "Free. No late fee.",
        nothing: "Nothing to pay.",
        oneVisit: "Nothing to pay now.",
        credit: (left: number) => keptWhole(`Uses a free service visit. ${String(left)} left.`),
        link: (amount: string) => keptWhole(`${amount}, by payment link.`),
        /** While online payment is off: nothing now, and ops record the UPI payment once it arrives. */
        atVisit: (amount: string) => keptWhole(`${amount}, by UPI at the visit. Record it when it arrives.`),
      },
      book: "Book",
      booking: "Booking…",
      /** The panel's three steps, numbered: "1. Visit". */
      step: (number: number, name: string) => keptWhole(`${String(number)}. ${name}`),
      time: "Time",
      /** Each part of the day, over its starts. */
      periods: { morning: "Morning", afternoon: "Afternoon", evening: "Evening" },
      /** Beneath a day: how many starts are free. */
      free: (starts: number) => keptWhole(starts === 0 ? "Full" : `${String(starts)} free`),
      full: "Full",
      taken: "Taken",
      addCode: "Add a discount code",
      /** The panel's main action, once a time is chosen: "Book Tue 3 Nov, 2 pm", the hour and its am or pm on one line. */
      bookAt: (day: string, time: string) => keptWhole(`Book ${day}, ${time.replace(" ", "\u00a0")}`),
      chooseTime: "Choose a time",
      /** "Service visit, Wed 23 Sep, 11 am, with Sandeep Rawat." */
      summary: (visit: string, day: string, time: string, technician: string) =>
        keptWhole(`${visit}, ${day}, ${time}, with ${technician}.`),
      /** A technician the evening's re-plan may still change, fixed the evening before. */
      draftTechnician: (technician: string) => keptWhole(`${technician}, a draft until the evening before`),
      outcomes: {
        booked: "Booked.",
        being_booked: "Booked.",
        awaiting_payment: (amount: string, until: string) =>
          keptWhole(`Payment link sent for ${amount}. Held until ${until}.`),
        /** Razorpay made the link and did not text it (a number messaging may not text): ops copy or send it. */
        not_texted: (amount: string, until: string) =>
          keptWhole(`Payment link made for ${amount}, not texted. Held until ${until}.`),
      },
      /** What an "Already booked" refusal is about: the visit still to come, or a booking held on its link. */
      inTheWay: {
        visit: (kind: string, when: string) => keptWhole(`A ${kind} is booked for ${when}.`),
        held: (kind: string, when: string, until: string) =>
          keptWhole(`A ${kind} for ${when} is held until ${until}, unpaid.`),
        paid: (kind: string, when: string) => keptWhole(`A ${kind} for ${when} is paid and being booked.`),
        letGo: "Let it go",
        /** Asked before a held booking is let go: its link stops working. */
        letGoAsk: "Let this booking go? Its payment link stops working.",
        /** A link the browser would not copy, where it is written out above to select. */
        notCopied: "Not copied. Select the link above.",
        /** The same, where the link is written out nowhere else: it is given to copy by hand. */
        notCopiedHere: (url: string) => `Not copied. Copy it by hand: ${url}`,
        /** "7 am that day": a hold ending on its visit's own day. */
        thatDay: (clock: string) => keptWhole(`${clock} that day`),
        lettingGo: "Letting go…",
        letGone: "Let go. Book again.",
        errors: {
          hold_expired: "That booking was paid, lapsed or let go already.",
          not_permitted: "Your access doesn’t include this. Ask an admin.",
          not_found: "That booking no longer exists.",
          unavailable: "Razorpay couldn’t cancel its link, so it’s still held. Try again in a minute.",
          offline: "You’re offline. Reconnect and try again.",
          unknown: "That didn’t work. Try again.",
        },
      },
      link: "Payment link",
      loading: "Finding free times…",
      unreadable: "Couldn’t load free times.",
      retry: "Try again",
      errors: {
        taken: "That time isn’t free any more. Choose another.",
        already_booked: "Already booked, or a payment link is open for one.",
        name: "Type their name, in letters.",
        not_bookable: "That day or service can’t be booked.",
        no_product: "No hair patch on sale that day.",
        no_profile: "Record their hair profile first, under Hair patches.",
        code_not_applicable: "That code doesn’t apply to this visit.",
        invalid_request: "Already made good, or not owed. Close and look again.",
        code_off: "That code is switched off.",
        terms_changed: "Their free service visit was just used. Try again.",
        unavailable: "Razorpay couldn’t create the link. Try again in a minute.",
        not_found: "This client can’t be booked.",
        not_permitted: NOT_PERMITTED,
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    /**
     * Our words, all of them: ops cancelling a client's visit, which no board draws. Free to the client unless ops
     * apply the client's own late terms, with a reason.
     */
    cancel: {
      open: "Cancel",
      /** The button's whole name, since every row's says the same. */
      openLabel: (visit: string) => keptWhole(`Cancel the visit of ${visit}`),
      drawer: "Cancel visit",
      title: (name: string) => keptWhole(`Cancel ${name}’s visit`),
      loading: "Checking refund…",
      unreadable: "Couldn’t check the refund.",
      retry: "Try again",
      paid: {
        money: (amount: string, method: string) => keptWhole(`Paid ${amount} by ${method}.`),
        credit: "Paid with a free service visit.",
        nothing: "Nothing paid.",
      },
      /** Where a refund goes, by the payment's method: Razorpay adds methods, and one not named here is otherDestination. */
      destinations: { upi: "UPI", card: "card", netbanking: "bank account" } as Readonly<
        Record<string, string | undefined>
      >,
      otherDestination: "payment method",
      free: "Free cancellation",
      clientTerms: "Late terms",
      /** "Free to the client: Rs. 1,234 goes back to their UPI." */
      terms: (which: string, gives: string) => keptWhole(`${which}: ${gives}`),
      gives: {
        refund: (amount: string, to: string) => keptWhole(`${amount} refunded to their ${to}.`),
        kept: (amount: string) => keptWhole(`${amount} kept.`),
        restored: "free service visit returned.",
        lost: "free service visit used.",
        nothing: "nothing to refund.",
      },
      lateTerms: "Apply late terms",
      reason: "Reason",
      confirm: "Confirm cancellation",
      cancelling: "Cancelling…",
      /** "Cancelled. Rs. 1,234 goes back to their UPI." */
      done: (gives: string) => keptWhole(`Cancelled. ${gives.charAt(0).toUpperCase()}${gives.slice(1)}`),
      termsChanged: "The free-change period has ended. Check the refund and try again.",
      errors: {
        not_permitted: NOT_PERMITTED,
        not_changeable: "Started, passed or already cancelled.",
        invalid_request: "Give a reason.",
        unavailable: RAZORPAY_DOWN,
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    /**
     * Our words, all of them: ops closing a visit by hand, for work whose technician's phone was lost before it sent
     * it. No board draws it.
     */
    handClose: {
      open: "Close the visit",
      openLabel: (visit: string) => keptWhole(`Close the visit of ${visit} by hand`),
      title: (name: string) => keptWhole(`Close ${name}’s visit by hand`),
      outcome: "Outcome",
      outcomes: { done: "Done", partial: "Partly done", no_show: "No-show" },
      loading: "Checking the visit…",
      unreadable: "Couldn’t check the visit.",
      retry: "Try again",
      /** A consultation and fit in one visit, whose choice the technician's phone never sent: their app's words. */
      choice: {
        legend: "The client’s choice",
        declined: "Decided against it",
        when: "When",
        fitted: "Fitted at this visit",
        later: "Book the first fit",
        /** What closing does next, by what was chosen. */
        ends: {
          fitted: (hairPatch: string) => keptWhole(`Closing asks them to pay for ${hairPatch}.`),
          paid: (hairPatch: string) => keptWhole(`Already paid for ${hairPatch}.`),
          later: "Ends as a consultation. Their first fit goes on Tasks to book.",
          laterPaid: "Ends as a consultation. Refund their payment or keep it for the first fit, on Tasks.",
          declined: "Ends as a free consultation. Nothing to pay.",
          declinedPaid: "Ends as a free consultation. Closing refunds their payment.",
        },
      },
      /** What Close visit waits for, said beneath it. */
      waits: {
        choice: "Choose the hair patch, or Decided against it.",
        times: "Set when it started and finished.",
      },
      started: "Started",
      ended: "Finished",
      reason: "What happened",
      confirm: "Close visit",
      closing: "Closing…",
      done: {
        done: "Closed as done.",
        partial: "Closed as partly done. A follow-up is on Tasks.",
        no_show: "Closed as a no-show. Rule on it in No-shows.",
      },
      errors: {
        not_permitted: NOT_PERMITTED,
        already_closed: "Already closed or cancelled.",
        too_early_to_close: "Too early: the visit, or the no-show’s wait, hasn’t run yet.",
        no_check_in: "No check-in from the technician, so it can’t close as a no-show.",
        times: "Times must be on the visit day, in order, and not in the future.",
        reason: "Say what happened.",
        choice: "This visit has changed. Choose again.",
        settled: "The technician’s record has come in. Close it again.",
        not_found: "This visit no longer exists.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    /** "9 am to 12 pm", as the dispatch drawer writes a window. */
    time: (from: string, to: string) => keptWhole(`${from} to ${to}`),
    types: {
      consultation: "Consultation",
      first_fit: "First fit",
      service: "Service visit",
      replacement: "Replacement",
    },
    /** "First fit · Mane Man Essential": the kind, and the service it was sold as where that says more. */
    what: (kind: string, service: string | null) => keptWhole(service === null ? kind : `${kind} · ${service}`),
    /** A visit to come, by where it stands, and one done, by how it was closed. */
    stages: {
      booked: "Booked",
      arrived: "At the door",
      in_progress: "In progress",
      done: "Done",
      closing: "Not closed",
      missed: "Nobody arrived",
    },
    outcomes: { done: "Done", partial: "Partly done", no_show: "No-show" },
    statuses: { cancelled: "Cancelled", terminated: "Not done" },
    /** Paid ahead, or covered by a credit: the client app's own badge. */
    prepaid: "Prepaid",
  },
  /*
   * Our words, all of them: the board draws a Payments tab and nothing in it.
   * It is the record's own payments and refunds, and the credits a client can
   * be given or have taken away by hand (docs/decisions/0068-a-paid-hold-is-kept.md).
   */
  payments: {
    title: "Payments and refunds",
    columns: {
      date: "Date",
      reference: "Reference",
      what: "For",
      method: "Method",
      amount: "Amount",
      state: "Status",
    },
    /** The bar that narrows them to a period, named aloud only. */
    narrow: "Narrow the payments",
    /** The column of each payment's refund button, named aloud only. */
    refundColumn: "Refund",
    none: "No payments yet.",
    /** "Service visit of 22 Aug 2027", and a late fee named as one. */
    visit: (type: string, date: string) => keptWhole(`${type} of ${date}`),
    /** Its day alone, after the visit's kind or on the line beneath it: "of 22 Aug 2027". */
    visitDay: (date: string) => keptWhole(`of ${date}`),
    unlinked: "Payment",
    lateFee: "Late fee",
    refund: "Refund",
    paymentStates: {
      authorized: "Processing",
      captured: "Paid",
      refunded: "Refunded",
      partially_refunded: "Partly refunded",
    },
    refundStates: { created: "Processing", processed: "Refunded", failed: "Failed" },
    /** Beneath the reference of a payment made by UPI at the visit: the bank's own, as ops recorded it. */
    utr: (utr: string) => keptWhole(`UTR ${utr}`),
    /** What a late change or a no-show's charge kept of the payment: "Rs. 1,234 kept, cancelled late". */
    kept: (amount: string, why: string) => keptWhole(`${amount} kept, ${why}`),
    keptFor: { cancelled: "cancelled late", moved: "moved late", no_show: "not home" },
    /** A payment refunded by ops, with why: one made twice. */
    refundOpen: "Refund",
    refundLabel: (amount: string) => keptWhole(`Refund ${amount} of this payment`),
    refundReason: "Why",
    refundAmount: "Amount, Rs.",
    /** What is wrong with the amount typed: more than is left, or nothing. */
    refundAmountOver: (left: string) => keptWhole(`No more than ${left}.`),
    refundAmountNone: "Enter an amount.",
    refundConfirm: (amount: string) => keptWhole(`Refund ${amount}`),
    refundAsked: (amount: string) => keptWhole(`Refund of ${amount} on its way.`),
    refundErrors: {
      refund_not_due: "Already refunded, or a refund is on its way.",
      paid_by_upi: "Paid by UPI at the visit: refund it by UPI from the bank.",
      unavailable: "Razorpay didn’t make the refund. Make it by hand in Razorpay, once.",
      invalid_request: "Say why, and give an amount no more than is left.",
      not_found: "This payment can’t be refunded here.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /* Our words, all of them: the payment links Razorpay texted the client, and an open one's address to send again. */
  links: {
    title: "Payment links",
    columns: { sent: "Sent", reference: "Reference", for: "For", amount: "Amount", state: "Status" },
    /** The column of an open link's copy button, named aloud only. */
    copyColumn: "Copy",
    none: "No payment links yet.",
    unsent: "Not sent",
    /** "Natural hair patch, visit of 25 Sep 2027", the visit on one line. */
    what: (product: string, day: string | null) =>
      keptWhole(day === null ? product : `${product}, visit\u00a0of\u00a0${day}`),
    states: {
      making: "Creating…",
      open: "Unpaid",
      paid: "Paid",
      refused: "Refused by Razorpay",
      lapsed: "Closed unpaid",
    },
    paidOn: (date: string) => keptWhole(`Paid ${date}`),
    copy: "Copy link",
    copyLabel: (what: string) => keptWhole(`Copy link · ${what}`),
    copied: "Link copied.",
    /** The browser would not copy it: the address, to copy by hand. */
    notCopied: (url: string) => `Not copied. Copy it by hand: ${url}`,
  },
  /* Our words, all of them: where each finished visit's invoice stands in Books. */
  invoices: {
    title: "Invoices",
    columns: ["Visit", "Invoice"],
    none: "No invoices yet.",
    states: { to_raise: "Not raised", draft: "Draft in Books", issued: "Sent" },
    sentOn: (date: string) => keptWhole(`Sent ${date}`),
  },
  /** Putting a client's free service visits right by hand (POST /api/clients/{id}/credits). */
  credits: {
    title: "Free service visits",
    adjust: "Change",
    /** The card's rows, as the redesign draws them: Left "2 visits", Use by "3 Jan 2028". */
    left: "Left",
    none: "None",
    visits: (count: number) => keptWhole(`${String(count)} ${Math.abs(count) === 1 ? "visit" : "visits"}`),
    useBy: "Use by",
    from: "From",
    /** Where the visits held came from: "1 referral reward; 1 remedy, technician late". */
    origins: {
      referral: (visits: number) => keptWhole(`${String(visits)} referral ${visits === 1 ? "reward" : "rewards"}`),
      remedy: (visits: number, why: string) =>
        keptWhole(`${String(visits)} ${visits === 1 ? "remedy" : "remedies"}, ${why}`),
      ops: (visits: number) => keptWhole(`${String(visits)} given by ops`),
      import: (visits: number) => keptWhole(`${String(visits)} carried over`),
    },
    change: "Add, or remove with a minus",
    reason: "Reason",
    reasons: [
      { reason: "correction", label: "Correction" },
      { reason: "goodwill", label: "Goodwill" },
    ],
    save: "Save free visits",
    /** The change refused, with what they hold: no more can be taken away. */
    tooMany: (most: number, held: number) =>
      keptWhole(
        `Enter -${String(most)} to ${String(most)}. They have ${String(held)} left, so remove at most ${String(held)}.`,
      ),
    saving: "Saving…",
    saved: (count: number) => keptWhole(`Done. They now have ${String(count)} ${count === 1 ? "visit" : "visits"}.`),
    errors: {
      not_permitted: NOT_PERMITTED,
      invalid_request: "Enter -12 to 12, not 0.",
      not_found: "This client no longer exists.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /*
   * Our words, all of them: the design draws a Referrals tab and nothing in it. Who sent the invite heads the page; the
   * tab says what it earns, or gives a way to attach one for a friend who booked away from its page.
   */
  invite: {
    title: "Invite",
    erased: "Erased client",
    grant: "Reward",
    grants: {
      pending: "Given once this client is fitted",
      held: "Held for review",
      approved: "Given",
      granted: "Given",
      rejected: "Rejected",
      expired: "None: the invite lapsed",
      clawed_back: "Reversed: first fit refunded",
    },
    since: "Since",
    attachedBy: "Attached by",
    why: "Reason",
    none: "No invite.",
    /** For a friend who booked away from the invite's page; it opens the form in a drawer. */
    attach: "Attach an invite",
    form: {
      code: "Invite code",
      reason: "Reason",
      save: "Attach invite",
      saving: "Attaching…",
      errors: {
        not_permitted: NOT_PERMITTED,
        unknown_invite: "No invite with that code.",
        own_invite: "That’s their own invite.",
        invalid_request: "Enter the code and a reason.",
        not_found: "This client no longer exists.",
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    news: {
      attached: "Invite attached.",
      already_invited: "Already attached.",
    },
  },
  /** The package a client is on (docs/decisions/0211-packages.md). */
  package: {
    title: "Package",
    label: "Current package",
    none: "None yet",
    recommended: (name: string) => keptWhole(`${name}, as recommended`),
    errors: {
      not_found: "That package or client is gone. Here’s the latest.",
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unknown: FAILED,
    },
  },
  /**
   * Asked as Care close a guarantee claim or a chat about the hair system the client wears
   * (docs/decisions/0273-why-a-hair-system-failed.md): No, or Yes with why. Our words.
   */
  atFault: {
    label: "Was the hair patch at fault?",
    no: "No",
    yes: (reason: string) => keptWhole(`Yes · ${reason}`),
  },
  /** Every piece the client has been fitted with. */
  pieces: {
    title: "Hair patches",
    columns: {
      code: "Hair patch",
      base: "Base",
      fitted: "Fitted",
      lot: "Supplier lot",
      due: "Replace due",
      cameOff: "Came off",
      why: "Why",
    },
    /** The column of each row's button, named aloud only. */
    actionsColumn: "Change",
    /** Why one came off: its failure's reason as ops word it, or that another took its place. */
    failed: (reason: string | null) =>
      reason === null ? "Failed" : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}`,
    replaced: "Replaced",
    /** With the code made for a piece fitted with no label on it, which can be written on it later. */
    noLabel: "No label",
    /** Marking one failed, and taking that back, for the reasons atFault offers. Our words. */
    failure: {
      mark: "Mark failed",
      markLabel: (code: string) => keptWhole(`Mark ${code} failed`),
      title: (code: string) => keptWhole(`Mark ${code} failed`),
      reason: "Why it failed",
      pickReason: "Pick a reason",
      failedOn: "Day it failed",
      marking: "Marking…",
      undo: "Undo",
      undoLabel: (code: string) => keptWhole(`Undo ${code} failed`),
      undoing: "Undoing…",
      errors: {
        failure_reason: changed("That reason is no longer listed."),
        failed_on: "Pick a day from its fit to today.",
        not_changeable: changed("Its failure changed meanwhile."),
        not_found: changed("Not found."),
        not_permitted: NOT_PERMITTED,
        offline: OFFLINE,
        unconfirmed: UNCONFIRMED,
        unknown: FAILED,
      },
    },
    // The board draws no client without a piece, and every client has none until they are fitted.
    empty: "No hair patch fitted yet.",
  },
  /*
   * Our words, all of them: no board draws the client's hair profile (docs/decisions/0106-a-clients-hair-profile.md).
   * The codes are the API's.
   */
  profile: {
    title: "Hair profile",
    none: "No hair profile yet.",
    /** What it was, in a drawer from its head: each change, when, by whom, and from what to what. */
    history: {
      title: "Hair profile history",
      /** "12 Dec 2026, 10:25 am" */
      when: (date: string, time: string) => keptWhole(`${date}, ${time}`),
      /** Read aloud for the arrow between what a value was and what it became. */
      to: "to",
      cleared: "Cleared",
      none: "No changes.",
    },
    atVisit: (name: string, visit: string) => keptWhole(`${name}, at the ${visit.toLowerCase()}`),
    byOps: (staff: string) => keptWhole(`${staff}, correction`),
    /** The client's own answers to the questions before a visit. */
    byClient: "Client, before the visit",
    unnamed: "A technician",
    aVisit: "visit",
    /** The headings the profile's rows stand under. */
    groups: { base: "Base", hair: "Hair", product: "Product", history: "Health history" },
    rows: {
      norwood_stage: "Norwood stage",
      base_width_in: "Base width, in",
      base_length_in: "Base length, in",
      colour: "Colour",
      grey_percent: "Grey, %",
      density_percent: "Density",
      product: "Product",
      attachment: "Tape or glue",
      remedies: "Remedies tried",
      transplant_year: "Transplant year",
      skin_and_allergies: "Skin conditions and allergies",
    },
    stages: { I: "I", II: "II", III: "III", IV: "IV", V: "V", VI: "VI", VII: "VII" },
    colours: { "1": "#1", "1B": "#1B", "2": "#2", "3": "#3", "4": "#4", "5": "#5", "6": "#6", "7": "#7", "8": "#8" },
    densities: { 80: "80%", 100: "100%", 120: "120%", 130: "130%", 140: "140%" } satisfies Record<
      (typeof DENSITIES)[number],
      string
    >,
    attachments: { tape: "Tape", glue: "Glue", both: "Tape and glue" },
    remedies: {
      none: "None",
      minoxidil: "Minoxidil",
      finasteride: "Finasteride",
      transplant: "Transplant",
      other_systems: "Other hair patches",
      other: "Other",
    },
    notRecorded: "Not recorded",
    product: "Hair patch",
    invalid: "Check this field.",
    /** A value already recorded in another row, which the API would not take: "Check Base width, in." */
    invalidIn: (rows: readonly string[]) => keptWhole(`Check ${rows.join(" and ")}.`),
    failed: FAILED,
    moved: "The profile changed while you were editing. Review it and try again.",
    save: "Save new version",
  },
  photos: {
    locked: "Locked",
    title: (name: string) => keptWhole(`Photos of ${name}`),
    /** The board's words, with the client's first name where it writes "Rohit". */
    warning: (_firstName: string) => "Viewing is logged.",
    open: "View photos",
    /** The state the board draws once they are open, with the time the API logged the opening, by its own clock. */
    opened: (time: string) => keptWhole(`Open · logged ${time}`),
    /**
     * The board writes who opened them last ("AK · 19 Sep"); this
     * is the log it promises the city head, each opening before this one.
     */
    before: "Opened before",
    beforeRow: (by: string, date: string, time: string) => keptWhole(`${by} · ${date}, ${time}`),
    neverBefore: "Never opened before.",
    /** The earlier visits' photographs, fetched only when asked for. */
    earlier: (visits: number) => keptWhole(`Show ${String(visits)} earlier ${visits === 1 ? "visit" : "visits"}`),
    angles: { front: "Front", top: "Top", left: "Left", right: "Right", hair: "Hair" },
    // The board draws one visit's five angles; a visit has a set before and a set after.
    phases: { before: "Before", after: "After" },
    /** The board's caption beneath a visit's photographs: "22 Aug 2027 · service visit · Imran", a part not recorded left out. */
    caption: (date: string, type: string | null, technician: string | null) =>
      [date, type, technician].filter((part) => part !== null).join(" · "),
    // The four visit types, as the board's caption writes one.
    types: {
      consultation: "consultation",
      first_fit: "first fit",
      service: "service visit",
      replacement: "replacement",
    },
    // A photograph's description for a screen reader; the board draws no captions.
    alt: (angle: string, phase: string, date: string) => `${angle}, ${phase.toLowerCase()} the visit of ${date}`,
    // The board draws no client without photographs, and no photograph that would not load.
    empty: "No photos yet.",
    errors: {
      not_permitted: NOT_PERMITTED,
      unavailable: "Couldn’t log the view, so photos stay locked.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: "Photo didn’t load.",
    },
  },
  consents: {
    title: "Consents",
    /** The readable copy of everything held about them, which Care sends a client who asks for it. */
    exportData: "Download their data",
    /** The board's four columns. */
    columns: { purpose: "Purpose", state: "Status", date: "Date", source: "Source" },
    purposes: {
      photos_own_record: "Photos for the visit record",
      photos_referral_cards: "Photos on referral cards",
      photos_marketing: "Photos in marketing",
      whatsapp_visits: "WhatsApp about visits",
      whatsapp_launches: "WhatsApp about launches",
    },
    states: { given: "Given", not_given: "Not given", withdrawn: "Withdrawn" },
    /** Measuring their use of the app: on until they turn it off there, so On or Off rather than given. */
    usage: { purpose: "App use measured", on: "On", off: "Off" },
    /**
     * Where each consent was given (docs/decisions/0094-where-a-consent-was-given.md). The board writes
     * "App" and "Site"; these name the place, short enough for its column.
     */
    sources: {
      site_booking: "Site",
      site_waitlist: "Waitlist",
      referral_landing: "Invite",
      whatsapp_booking: "WhatsApp",
      whatsapp_try_on: "WhatsApp",
      try_on: "Try-on",
      app_booking: "Booking",
      app_profile: "Profile",
      app_share_sheet: "Refer",
      technician: "Technician",
      erasure: "Erasure",
      message_link: "Stop link",
      whatsapp_stop: "STOP reply",
      told_staff: "Told staff",
    },
    /**
     * A consent with no place kept: given before this release on a notice several places showed, written
     * by the Worker it replaced before it was deployed, or switched from a copy of the app loaded before it.
     */
    notRecorded: "Not recorded",
    /**
     * The board draws no deletion request, and the route answers
     * with the client's latest one, which belongs beside their consents.
     */
    deletion: {
      requested: (date: string) => keptWhole(`Deletion requested ${date}.`),
      rejected: (date: string) => keptWhole(`Deletion requested ${date}, rejected.`),
    },
  },
  /**
   * Our words, all of them: no board draws erasing a client from their page. It is for a request made outside the
   * app, on WhatsApp or the phone; one made in the app is decided in Deletion requests, which tells the client.
   */
  erasure: {
    title: "Erase client",
    open: "Erase",
    openLabel: (name: string) => keptWhole(`Erase ${name}`),
    confirmLabel: (name: string) => keptWhole(`Erasing ${name}`),
    warning: "This erases them now. It can’t be undone.",
    /** The runbook's first step, "Check the request comes from the number's owner". */
    checked: "I’ve confirmed this with them, on their own number.",
    /** Erasure blanks the number, after which nobody can find the chat on the phone: ops tell them, then delete it. */
    chatDeleted: "I’ve told them, and deleted their chat on the WhatsApp phone.",
    confirm: (name: string) => keptWhole(`Erase ${name}`),
    erasing: "Erasing…",
    /** Why nothing was erased, and what ops may do about it. */
    owed: {
      visit_booked: "They have a visit booked. Cancel it on Visits, which refunds them, then erase.",
      payment_held: "A refund is still owed. Erase once Payments shows it refunded.",
      payment_owed: "A payment link is still unpaid.",
    },
    /** To erase today all the same, when what is owed cannot be settled first. */
    settle: {
      visit_booked: "Cancel it and refund them in full.",
      payment_held: "I’ll make sure it’s refunded today.",
      payment_owed: "Cancel the link and write off what’s owed.",
    },
    anyway: "Erase anyway",
    done: {
      title: "Client erased",
      body: "Done. Zoho is finished from Tasks.",
      back: "Find a client",
    },
    /** The page of a client erased since, which keeps only their visits and money. */
    record: {
      title: "Erased client",
      /** Whose visit the panels that cancel or close one name. */
      whose: "the erased client",
      on: (date: string) => keptWhole(`Erased on ${date}.`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("Already erased."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /*
   * The client's record in figures (src/domain/visits/client-history.ts). The design
   * draws no such tab, so every line below is a placeholder; the figures
   * themselves are the ones the board's own drawer implies, "Visits so far: 11
   * · last 22 Aug", and the head's "Replacement due".
   *
   * A count of nought is a true nought and is written as one. A figure nothing
   * records is written in words, never as a dash or a zero (PR #89, PR #100).
   */
  history: {
    title: "History",
    /** Its two cards, as the redesign titles them. */
    summary: "Summary",
    activity: "Activity",
    rows: {
      firstFit: "First fit",
      services: "Service visits",
      replacements: "Replacements",
      issues: "Issues raised",
    },
    /** A client we have never fitted, and one whose earlier visits were never recorded here, read the same. */
    noFirstFit: "No first fit",
    noIssues: "None",
    /** "3, 1 open"; all of them open, "1, open". */
    issues: (raised: number, open: number) =>
      keptWhole(open === raised ? `${String(raised)}, open` : `${String(raised)}, ${String(open)} open`),
  },
} as const;
