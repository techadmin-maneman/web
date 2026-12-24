// The Care inbox's words (Customer Care; docs/decisions/0129-the-care-inbox.md). The page imports them itself, so
// they stay out of the console's first load.

import { changed, FAILED, named, NOT_PERMITTED, OFFLINE, UNCONFIRMED, WAITING_FOR } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { hasName } from "@rules/lib/person-name.ts";

/** Either of a leave's two days refused. */
const LEAVE_DAYS = "The leave must end today or later, and not before it starts.";

export const care = {
  title: "Chats",
  views: { mine: "Mine", open: "Waiting on us", waiting: "Waiting on client", closed: "Closed", all: "All" },
  show: "Show",
  none: "No chats here.",
  search: "Name or number",
  find: "Find",
  clear: "Clear",
  /** More chats than one page holds. */
  more: "Show older chats",
  /** In Closed and All: the chats of clients we have only written to, by our own messages. */
  ours: "Show chats with only our messages too",
  loadingMore: "Loading…",
  latest: (count: number) => keptWhole(`Latest ${String(count)}`),
  columns: {
    client: "Client",
    number: "Number",
    carePerson: "Care person",
    said: "Last message",
    replyBy: "Reply by",
    at: "Last",
    open: "Open",
  },
  /** "Imran Khan · Technician": one of ours writing to our number. */
  technicianName: (name: string) => keptWhole(`${name} · Technician`),
  /** When our reply is due, "21 Sep, 11:42 am"; past it, overdue. */
  replyBy: (when: string) => when,
  overdue: (when: string) => keptWhole(`Overdue · ${when}`),
  noLine: "Only our messages",
  open: "Open",
  /** The list beside the open chat, and the open chat's place before one is chosen. */
  chats: "Chats",
  choose: "Choose a chat to read it here.",
  /** The list in two parts, "Priority 3" over "Others 2": the count left off while more are still to be shown. */
  parts: { priority: "Priority", others: "Others" },
  part: (title: string, count: number) => keptWhole(`${title} ${String(count)}`),
  /** Beside the name: why a chat comes first (docs/decisions/0388-every-message-in-the-chat.md). */
  why: {
    asked_for_person: "Asked for a person",
    problem: "Problem",
    visit_today: "Visit today",
    visit_tomorrow: "Visit tomorrow",
  },
  /** Said as the list reads itself again and finds a chat it had not shown. */
  newChat: (who: string) => keptWhole(`New chat from ${who}`),
  thread: {
    title: (who: string) => keptWhole(`Chat with ${who}`),
    empty: "Nothing said yet.",
    client: "Client",
    note: "Note",
    erased: "Erased",
    /** Beneath one of our automatic messages: "Automatic · Visit reminder · 9:12 am · delivered · read". */
    automatic: "Automatic",
    /** Beneath a button they pressed: "Nikhil · button · 11:02 am". */
    button: "button",
    today: "Today",
    /** In the reply box's place: WhatsApp takes our words only within a day of theirs. */
    notWritten: "They haven’t written yet. Call them instead.",
    /** In its place too, in a chat whose number is theirs no more. */
    unreachable: "This chat can’t be replied to.",
    delivered: "delivered",
    notDelivered: "not\u00a0delivered",
    read: "read",
    queued: "waiting to send",
    /** A photograph in a message (docs/decisions/0410-photos-in-the-chat.md): pressed, it opens whole in a tab of its own. */
    openPhoto: "Open the photo",
    showPhoto: "Show the photo",
    photoFailed: "Couldn’t load the photo.",
    photoUnopened: "The photo didn’t open. Try again.",
    /** Beneath one they sent that is not ours to show yet, or never will be. */
    photo: {
      coming: "photo on its way",
      lost: "photo didn’t reach us",
      /** Beneath the first of several sent together on Instagram. */
      others: keptWhole("others on Instagram"),
    },
    close: "Close",
    notSent: "Not sent",
    /** Beneath one whose sending was never answered. */
    unconfirmed: "May not have gone",
    /** "Not delivered · WhatsApp refused it (131047)". */
    refused: (code: string | null) =>
      keptWhole(`Not delivered · WhatsApp refused it${code === null ? "" : ` (${code})`}`),
    technicianPage: "Technician’s page",
    /** Beneath the name in the chat's head: how long it has waited on us, and when our reply is due. */
    waiting: (waited: string) => keptWhole(`Waiting on us\u00a0· ${waited}`),
    replyBy: (when: string) => keptWhole(`reply by ${when}`),
  },
  compose: {
    label: "Reply",
    send: "Send",
    sending: "Sending…",
    note: "Add note",
    /** The reply box's other use: a note for the team, which the client never sees. */
    noteMode: "Note for the team",
    reason: "What it was about",
    closeChat: "Close chat",
    sent: "Sent.",
    noted: "Note added.",
    closed: "Chat closed.",
    failed: "That didn’t send. Try again, or call the client.",
    /** The same, of one who asked us not to contact them, or whose chat has no number. */
    failedNoCall: "That didn’t send. Try again.",
    /** No answer came in time: sent again unseen, they might get it twice. */
    unconfirmed: "It may not have gone. Check with them before you send it again.",
    /** On Instagram, where one that went is read back within a few minutes, and stands as sent then. */
    unconfirmedThere: "It may not have gone. Look here again in a few minutes before you send it again.",
    addPhoto: "Add a photo",
    removePhoto: "Remove the photo",
    photoUnread: "That photo couldn’t be read. Try another.",
    /** In the photo's place, while it is made small. */
    photoComing: "Getting the photo ready…",
    /** WhatsApp's own limit for the words beneath a photo. */
    captionLong: (most: string) => keptWhole(`With a photo, at most ${most} characters.`),
  },
  /** A client's chat on their own page, where they have written to us or we to them. */
  clientChat: {
    none: "No messages yet.",
    /** The switch between the chats of a client who writes from more than one number. */
    numbers: "Their numbers",
  },
  carePerson: {
    label: "Care person",
    none: "Not given yet",
    moveTo: "Move to",
    /** A Care person in the list by their name alone, by e-mail until a manager sets the name clients know them by. */
    member: (who: string) => who,
    move: "Move",
    moving: "Moving…",
    moved: (who: string) => keptWhole(`Moved to ${who}.`),
    noTeam: "No Care team yet",
    /** Beneath it: what puts someone on the team, and the way there. */
    noTeamWhy: "Give someone Customer Care access on Staff.",
    toStaff: "Open Staff",
    errors: {
      email: changed("No longer on the Care team."),
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** "asha@maneman.in · covered by ravi@maneman.in", while the Care person is off. */
  coveredBy: (person: string, cover: string) => keptWhole(`${person} · covered by ${cover}`),
  /** The Care numbers (docs/decisions/0144-care-numbers.md). */
  numbers: {
    title: "Care numbers",
    period: "Over",
    periods: { "7": "The last week", "30": "The last 30 days", "90": "The last 90 days" },
    /** "5 to 12 Oct", "28 Sep to 5 Oct" */
    span: (from: string, to: string) => keptWhole(`${from} to ${to}`),
    chats: "Chats",
    firstReply: "Median first reply",
    withinTarget: "Answered on time",
    sameDay: "Closed the same day",
    waitingOnUs: "Waiting on us now",
    overdue: "Overdue now",
    waitingOnClient: "Waiting on the client now",
    /** "42 min", in Care hours. */
    minutes: (value: number) => keptWhole(`${String(value)} min`),
    reasons: "What chats were about",
    noReasons: "No chats in these days.",
    remedies: "Remedies given",
    noRemedies: "No remedies given in these days.",
    /** "Fit problem · 2 remedies, 3 free service visits" */
    remedied: (label: string, remedies: number, visits: number) =>
      keptWhole(
        `${label} · ${String(remedies)} ${remedies === 1 ? "remedy" : "remedies"}, ${String(visits)} free service ${visits === 1 ? "visit" : "visits"}`,
      ),
    byPerson: "By Care person",
    columns: { person: "Care person" },
    noPeople: "No chats with a Care person yet.",
  },
  /** Free service visits Care give (docs/decisions/0143-remedies.md). */
  remedy: {
    panel: "Remedies",
    open: "Give free service visits",
    visits: "Free service visits",
    reason: "Why",
    note: "Note for the team",
    give: "Give",
    given: (visits: number) =>
      keptWhole(`Given: ${String(visits)} free service ${visits === 1 ? "visit" : "visits"}, on their account now.`),
    awaiting: "Above your limit, so a manager approves it first.",
    none: "No remedies in the last 30 days.",
    columns: ["Client", "Free visits", "Why", "Given", "Status", "Note"] as const,
    narrow: "Filter remedies",
    find: "Find a client",
    /** The last column, named aloud only: a manager's approve or decline. */
    decide: "Decide",
    states: { given: "Given", awaiting: "Awaiting approval", declined: "Declined" },
    reasons: {
      fit_problem: "Fit problem",
      technician_late: "Technician late",
      visit_missed: "Visit missed by us",
      product_fault: "Product fault",
      other: "Other",
    },
    approve: "Approve",
    decline: "Decline",
    approveLabel: (name: string) => keptWhole(`Approve the remedy for ${name}`),
    declineLabel: (name: string) => keptWhole(`Decline the remedy for ${name}`),
    /** Above the table, why one could not be approved or declined. */
    refused: (name: string, why: string) => `${name}: ${why}`,
    errors: {
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** Saved answers (docs/decisions/0141-quick-replies.md). */
  quick: {
    panel: "Quick replies",
    pick: "Quick reply",
    choose: "Choose one",
    none: "No quick replies yet.",
    title: "Title",
    text: "Answer",
    insertName: "Insert the client’s first name",
    insertNextVisit: "Insert their next visit",
    add: "Add",
    addOne: "Add a quick reply",
    /** A quick reply's own form, its title and words as they stand. */
    change: (title: string) => keptWhole(`Change ${title}`),
    changeOne: "Change the quick reply",
    save: "Save",
    retiring: {
      open: "Retire",
      label: (title: string) => keptWhole(`Retire the quick reply ${title}`),
      warning: (title: string) => keptWhole(`Retire ${title}? Care can’t pick it again.`),
      confirm: "Retire",
      sending: "Retiring…",
    },
    /** Several chosen in the list, retired together. */
    retiringSeveral: {
      open: "Retire",
      sending: "Retiring…",
      ask: (titles: readonly string[]) =>
        keptWhole(`Retire ${named(titles)}? Care can’t pick ${titles.length === 1 ? "it" : "them"} again.`),
      done: (count: number) => keptWhole(`${String(count)} retired.`),
      notDone: (count: number) => keptWhole(`${String(count)} not retired.`),
    },
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("That quick reply is gone."),
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The client beside their chat (docs/decisions/0140-the-client-panel.md). */
  panel: {
    title: "The client",
    next: "Next visit",
    last: "Last visit",
    credits: "Free service visits",
    city: "City",
    none: "None",
    noAddress: "No address yet",
    noCity: "Not known",
    /** A lead's, in Growth, in the place of a client's Care person. */
    owner: "Owner",
    leadSince: "Lead since",
    source: "Source",
    /** What made them a lead: the site's form, or what they did instead. */
    sources: {
      form: "Site",
      waitlist: "Waitlist",
      tryon: "Try-on",
      whatsapp: "WhatsApp",
      phone: "Phone",
      instagram: "Instagram",
    },
    /** Beside the chat of a number nobody is known by, as one that only wrote STOP. */
    noRecord: "No client record.",
    /** "Thu 24 Sep, 12 pm · Service visit": the dot held to the time, so a narrow column breaks after it. */
    visit: (when: string, kind: string) => keptWhole(kind === "" ? when : `${when}\u00a0· ${kind}`),
    links: {
      visits: "Book or move a visit",
      payments: "Payments and links",
      pieces: "Hair patch",
      consents: "Consents",
    },
  },
  /** A chat on Instagram, whose writer has given no number (docs/decisions/0414-instagram-in-the-inbox.md). */
  instagram: {
    /** The mark beside their name, and the name of one whose account has none to show. */
    mark: "Instagram",
    unnamed: "Instagram account",
    /** Beneath an answer given in Instagram's own app. */
    answeredThere: "In Instagram",
    tooLong: "Too long for Instagram. Shorten it, or send it in two.",
    /** What a reply there is refused with, in place of WhatsApp's words for it. */
    reply: {
      unavailable: "Replies can’t go from the console yet. Reply in Instagram.",
      window_closed: "They last wrote over 24 hours ago. Instagram takes no reply until they write again.",
    },
    link: "Link this account to a client, or save it as someone new.",
    linkTo: "Link to this client",
    linking: "Linking…",
    linked: "Linked.",
    name: "Their name",
    mobile: "Mobile number",
    heard: "How they heard of us",
    didNotSay: "Didn’t say",
    save: "Save as someone new",
    saving: "Saving…",
    saved: "Saved.",
    /** Saved under a number that was a client's already, whose the chat is then. */
    known: (name: string) =>
      hasName(name)
        ? `That number is ${name}’s. Linked to\u00a0them.`
        : "That number is a client’s already. Linked to\u00a0them.",
    missing: { name: "Type their name.", mobile: "Type their mobile number." },
    /** An account linked to the wrong client, taken off them. */
    unlink: {
      open: (name: string) => (hasName(name) ? `Unlink from ${name}` : "Unlink from this client"),
      note: (name: string) =>
        `The chat goes back to having no client, to link or save again. ${hasName(name) ? `${name}’s` : "Their"} record stays as it is.`,
      go: "Unlink",
      going: "Unlinking…",
      done: "Unlinked.",
      taken: changed("The chat isn’t linked to them any more."),
    },
    errors: {
      name: "Type their name.",
      mobile: "Type a ten-digit Indian mobile number.",
      invalid_request: "Check the fields marked.",
      taken: changed("The chat is somebody’s already."),
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The photographs the client sent with their reports, shown once asked for, as a viewing is logged. */
  reportPhotos: {
    show: (count: number) => keptWhole(count === 1 ? "Show the report photo" : `Show ${String(count)} report photos`),
    list: "Report photos",
    /** "MM-ISS-0032 · photo 2" */
    caption: (reference: string, n: number) => keptWhole(`${reference} · photo ${String(n)}`),
    alt: (reference: string, n: number) => `Photo ${String(n)} sent with ${reference}`,
    failed: "Some photos didn’t open. Show them again.",
  },
  /** A supplier's chat, or a wrong number's, marked so (docs/decisions/0396-whoever-writes-is-a-lead.md). */
  notAClient: {
    /** The button, and the chip beside their name once marked. */
    label: "Not a client",
    marked: "Not a client. Chat closed.",
    aLeadAgain: "A lead again.",
    errors: {
      not_a_client: "They’ve booked or left their number since.",
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** A matter sent to the client's city team (docs/decisions/0135-city-matters.md). */
  cityMatter: {
    open: "Send to city",
    label: "What the city team need to know",
    send: "Send",
    sent: (city: string) => keptWhole(`Sent to ${city}. It’s on their Tasks.`),
    errors: {
      city: "No city yet. Add their address first.",
      note: "Write what they need to know.",
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  /** The Care team, their days off and who covers whom (docs/decisions/0134-care-cover.md). */
  team: {
    title: "Care team",
    find: "Find a member",
    columns: {
      member: "Member",
      name: "Name clients see",
      clients: "Clients",
      daysOff: "Days off",
      leave: "Leave",
      today: "Today",
      alerts: "Alerts",
    },
    noName: "Not set",
    /** A row's name, read as what pressing it does. */
    open: (email: string) => keptWhole(`Open ${email}`),
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    noDaysOff: "None",
    noLeave: "None",
    /** "20 to 24 Oct", or one day on its own. */
    period: (from: string, to: string) => keptWhole(from === to ? from : `${from} to ${to}`),
    /** "On shift since 9:02 am" */
    onShift: (since: string) => keptWhole(`On shift since ${since}`),
    offShift: "Off shift",
    leftTeam: "No longer on the team",
    moveAll: "Move all clients",
    moveAllLabel: (email: string) => keptWhole(`Move every client of ${email}`),
    moveAllTo: "Move every client to",
    move: "Move",
    dayOff: "Day off",
    /** Beside who is off: "covered by ravi@maneman.in". */
    coveredBy: (cover: string) => keptWhole(` · covered by ${cover}`),
    you: { on: (since: string) => keptWhole(`On shift since ${since}.`), off: "Off shift." },
    goOn: "Go on shift",
    goOff: "Go off shift",
    /** The devices that ring for each member. */
    alerts: {
      devices: (count: number) => keptWhole(count === 1 ? "On 1 device" : `On ${String(count)} devices`),
      off: "Off",
    },
    addLeave: "Add leave",
    addLeaveLabel: (email: string) => keptWhole(`Add leave for ${email}`),
    add: "Add",
    takeBack: "Cancel leave",
    takeBackLabel: (period: string) => keptWhole(`Cancel leave ${period}`),
    errors: {
      email: changed("No longer on the Care team."),
      days: WAITING_FOR.days,
      from: LEAVE_DAYS,
      to: LEAVE_DAYS,
      on: "Only the Care team go on shift.",
      not_found: changed("Not found."),
      not_permitted: NOT_PERMITTED,
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  reasons: {
    booking: "Booking…",
    move_or_cancel: "Move or cancel",
    fit_problem: "Fit problem",
    aftercare: "Aftercare",
    billing: "Billing",
    sign_in: "Signing in",
    try_on: "Try-on",
    data_request: "Their data",
    other: "Other",
  },
  /** errors.window_closed, of one who asked us not to contact them. */
  windowClosedNoCall: "No WhatsApp from them in 24 hours. They asked us not to contact them.",
  errors: {
    text: "Write something first.",
    // Deleted since it was added, or gone with a reply whose answer never came.
    photo_id: "That photo was already sent, or removed. Check the chat first.",
    busy: "Too many photos sent in chats today. Try tomorrow.",
    photo_invalid_file: "That photo couldn’t be read. Try another.",
    failure_reason: changed("That reason is no longer listed, or they wear no hair patch now."),
    unavailable: "Replies can’t go from the console yet. Reply on the office WhatsApp.",
    /** WhatsApp lets our own words through only within 24 hours of the client's last message. */
    window_closed: "No WhatsApp from them in 24 hours. Call them instead.",
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
