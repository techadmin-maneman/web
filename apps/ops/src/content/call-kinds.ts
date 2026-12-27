// The words of Settings · Calls · Kinds of call: the list, adding one, and a kind's own page.

import type { CallKindShape, Detail, DETAIL_GROUPS, KindChange } from "@rules/policy/call-kinds.ts";
import type { Compared } from "@rules/policy/call-tries.ts";
import { clockAt, clockOf, indiaDate } from "@maneman/web-kit/dates";
import { counted } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { dayTime, plainDate, plainDay } from "@maneman/web-kit/plain-date";
import type { components } from "../api-schema.ts";
import { callSaid } from "./call-said.ts";
import { calls } from "./calls.ts";
import { FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { said } from "./said.ts";
import { atTime } from "./when.ts";

type Tried = components["schemas"]["CallKindTries"]["callers"][number];
type Listed = components["schemas"]["CallKindList"]["kinds"][number];

const changes = (many: number): string => counted(many, "change", "changes");
const listed = (names: readonly string[]): string =>
  new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);
const isToday = (at: string, today: string): boolean => indiaDate(at) === today;
/** "4:12 pm", or "Fri 18 Dec, 4:12 pm" for another day; and with today by its name, "today, 4:12 pm". */
const timeOrDay = (at: string, today: string): string => keptWhole(isToday(at, today) ? clockOf(at) : dayTime(at));
const dayAndClock = (at: string, today: string): string =>
  isToday(at, today) ? keptWhole(`today, ${clockOf(at)}`) : timeOrDay(at, today);
/** A count in a sentence: "over the four". */
const inWords = (many: number): string =>
  ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][many] ?? String(many);
const minuteOf = (minute: number): string =>
  clockAt(`${String(Math.floor(minute / 60))}:${String(minute % 60).padStart(2, "0")}`).replace(":00", "");
const capital = (words: string): string => `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;

/** A part of a kind inside a sentence: "Arjun changed the brief first", "Arjun’s brief". */
const nouns = {
  opening_en: "English opening line",
  opening_hi: "Hindi opening line",
  brief: "brief",
  finds: "answers to find out",
  scorecard: "scorecard",
  never: "never list",
  low_below: "low score",
  worked: "answer that says it worked",
  told: "details it is told",
  library: "library files",
  books: "booking choice",
  model: "model",
  voice: "voice",
  team: "reviewing team",
} satisfies Record<KindChange["part"], string>;
/** Whether what was changed is spoken of as many: several parts, or one said in the plural. */
const PLURAL: ReadonlySet<KindChange["part"]> = new Set(["finds", "told", "library"]);
const areMany = (parts: readonly KindChange["part"][]): boolean =>
  new Set(parts).size > 1 || parts.some((part) => PLURAL.has(part));
const theParts = (parts: readonly KindChange["part"][]): string =>
  parts.length === 0 ? "this kind" : listed([...new Set(parts)].map((part) => `the ${nouns[part]}`));

/** Of the library files of a kind, which may be so before it is approved, or once a longer one takes a place. */
const TOO_LONG_TOGETHER = "The library items are too long together";

const CHOICES = "Give two choices or more, with commas between.";

export const callKinds = {
  title: "Kinds of call",
  columns: { kind: "Kind", lastTest: "Last test", toDo: "To do", actions: "Actions" },
  lastTest: {
    none: "Not tested",
    scored: (score: number, at: string) => keptWhole(`${String(score)}, ${plainDate(indiaDate(at))}`),
  },
  teams: { growth: "Growth", care: "Care" } satisfies Record<Listed["team"], string>,
  status: { on: "On", notApproved: "Not approved", retired: "Retired" },
  /** The first thing a kind waits for. */
  toDo: {
    brief: "Write the brief",
    opening_en: "Write the English opening line",
    opening_hi: "Write the Hindi opening line",
    scorecard: "Add a line to the scorecard",
    model: "Choose a model",
    voice: "Choose a voice",
  } satisfies Record<Listed["missing"][number], string>,
  toApprove: "Draft to approve",
  /** A kind's draft in its head: "Draft, 3 changes", and "3 changes" on a phone. */
  draft: (many: number) => `Draft, ${changes(many)}`,
  changes: (many: number) => changes(many),
  reviews: (team: string) => `${team} reviews`,
  usedBy: (flows: readonly string[]) => `Used by ${listed(flows)}`,
  says: "What it says",
  version: "Version",
  /** `approved` is the one approved while calls do not go by it yet. */
  versions: { new: "New", now: "On calls now", approved: "Approved" },
  texts: { opening_en: "Opening line, English", opening_hi: "Opening line, Hindi", brief: "Brief" },
  notWritten: "Not written",
  finds: { title: "To find out", columns: ["Answer", "Type"], none: "None yet." },
  types: {
    yes_no: "Yes or no",
    one_of: "One of a list",
    day: "A day",
    time: "A time",
    number: "A number",
    words: "Words",
  },
  scorecard: { title: "Scorecard", columns: ["Question", "Yes when"], never: "Never", low: "Low below" },
  lowBelow: (score: number) => `${String(score)} of 100`,
  told: {
    title: "What it is told",
    columns: ["About", "What"],
    person: "The person",
    none: "None",
    about: "About the person",
    groups: {
      person: "The person",
      home: "Where they live",
      visit: "Their visit",
      patch: "Their hair patch",
      money: "Money",
      notes: "Notes and chats",
    } satisfies Record<keyof typeof DETAIL_GROUPS, string>,
  },
  details: {
    first_name: "First name",
    full_name: "Full name",
    language: "Language",
    lead_or_client: "Lead or client",
    area: "Area",
    area_served: "Whether we serve it",
    address: "Full address",
    visit_day: "Day",
    visit_time: "Time",
    technician_first_name: "Technician’s first name",
    fit_date: "Date of their fit",
    patch_range: "Hair patch range they wear",
    service_due: "When service is due",
    hair_profile: "Hair profile, without skin and allergies",
    amount_due: "Amount due",
    last_payment: "Last payment",
    bought: "What they bought",
    staff_notes: "Staff notes",
    chats: "Last 50 chat messages",
  } satisfies Record<Detail, string>,
  /** Those that need their group over them to be clear, where they stand in a line without it. */
  detailsAlone: {
    area_served: "Whether we serve their area",
    visit_day: "Visit day",
    visit_time: "Visit time",
    hair_profile: "Hair profile (no skin or allergies)",
  } as Partial<Record<Detail, string>>,
  library: { title: "Library", retired: (name: string) => `${name}, retired` },
  setUp: { title: "Set up", columns: ["Setting", "Now"] },
  setUpRows: { voice: "Voice", model: "Model", books: "May book", team: "Reviewed by" },
  notChosen: "Not chosen",
  noVoice: "No voice chosen",
  voices: { asha: "Asha", meera: "Meera" } satisfies Record<NonNullable<CallKindShape["voice"]>, string>,
  models: { model_1: "Model 1", model_2: "Model 2" } satisfies Record<NonNullable<CallKindShape["model"]>, string>,
  books: { none: "No", demo: "Books a demo", move: "Moves a visit" } satisfies Record<CallKindShape["books"], string>,
  history: {
    title: "History",
    first: "First version",
    by: (name: string, day: string) => `${name}, ${day}`,
    use: "Use again",
    useLabel: (by: string) => `Use again: ${by}`,
    asks: "Go back to the version before?",
    body: (hasDraft: boolean) =>
      `It becomes a draft, to read and approve.${hasDraft ? " The draft there now goes." : ""}`,
    yes: "Go back",
    no: "Not now",
  },
  /** What a version changed, by the part of it. */
  parts: {
    opening_en: "Opening line, English",
    opening_hi: "Opening line, Hindi",
    brief: "Brief",
    finds: "To find out",
    scorecard: "Scorecard",
    never: "Never",
    low_below: "Low below",
    worked: "It worked when",
    told: "What it is told",
    library: "Library",
    books: "May book",
    model: "Model",
    voice: "Voice",
    team: "Reviewed by",
  } satisfies Record<KindChange["part"], string>,
  tabs: { says: "Says", finds: "Finds out", knows: "Knows", test: "Test" },
  latestTest: "Latest test call",
  notRung: "Not tested yet.",
  /** A test call of its newest words, with one of the team as a caller. */
  test: {
    button: "Test call",
    ring: "Ring",
    language: "Language",
    /** `who` plays the caller, null for the reader. */
    play: (who: string | null) => (who === null ? "You play" : "They play"),
    part: (who: string | null) => (who === null ? "Your part" : "Their part"),
    now: "Ring now",
    again: "Test again",
    choose: "Choose",
    you: (name: string) => `${name} (you)`,
    /** `who` is null for the reader. */
    calling: (who: string | null) =>
      who === null
        ? "Calling you now. The score comes when you hang\u00a0up."
        : `Calling ${who} now. The score comes when they hang\u00a0up.`,
    /** The hours in minutes past midnight, as ops set them. */
    hours: (opens: number, closes: number, day: "today" | "tomorrow") =>
      keptWhole(`Calls go out from ${minuteOf(opens)} to ${minuteOf(closes)}. Ring ${day} from ${minuteOf(opens)}.`),
    came: {
      nobody: "Nobody answered. Nothing was scored.",
      not_scored: "Not scored. Ring again.",
      not_placed: "The call didn’t go out. Ring again.",
      not_known: "We can’t tell if this call went out.",
      held: "Its words are being sent. Ring again in a minute.",
      later: "No score yet. It will be on this page.",
      changed: "This kind has changed. Ring now to try it as it is.",
    },
    errors: (who: string | null) => ({
      ...callSaid.test.errors(who ?? "Your"),
      not_ready: `${who === null ? "Your" : `${who}’s`} mobile isn’t on the list for test calls.`,
      in_progress: `${who === null ? "Your" : `${who}’s`} phone is on a test call. Ring again when it\u00a0ends.`,
      caller: "That caller is gone. Choose another.",
    }),
    toChoose: "Choose who to ring.",
    noCallers: "No callers yet.",
    noPhones: said.test.nobody,
    missingOne: (toDo: string) => `${toDo} before this is rung.`,
    missing: (names: readonly string[]) => `Write these before it can be rung: ${names.join(", ")}.`,
    /** Beneath a score: "of 100. On calls now: 75". */
    of: (now: number | null) => `of 100${now === null ? "" : `. On calls now: ${String(now)}`}`,
    phone: (who: string | null) => (who === null ? "Your phone" : `${who}’s phone`),
    played: (who: string | null, caller: string) => `${who === null ? "You" : "They"} played: ${caller}`,
    at: (at: string, today: string) => dayAndClock(at, today),
    words: { newest: null, on_calls: "The version on calls now.", earlier: "An earlier version." },
  },
  /** How its callers did, on a page of their own. */
  tries: {
    title: "Callers",
    who: "Callers played by us, rung on our own phones",
    columns: { caller: "Caller", state: "How it did", now: "On calls now", next: "New", why: "What changed" },
    is: { better: "Better", worse: "Worse", same: "Same", rung: "Rung", not_rung: "Not rung" } satisfies Record<
      Compared,
      string
    >,
    next: "Ring next",
    /** "New 79, on calls now 78, over the three rung", where each one rung has both scores. */
    averages: (words: string, both: number, rung: number) => (both > 1 && both === rung ? `${words} rung` : words),
    ring: (caller: string, again: boolean) => `${again ? "Ring again" : "Ring"}: ${caller}`,
    again: "Ring again",
    /** On a phone: "New 70 · Now 80 · It asked for a day." */
    row: (next: number | null, now: number | null, why: string | null) =>
      [next === null ? null : `New ${String(next)}`, now === null ? null : `Now ${String(now)}`, why]
        .filter((each) => each !== null)
        .join(" · "),
    link: (rung: number, all: number, worse: number) =>
      `Tried with ${String(rung)} of ${String(all)} callers${worse === 0 ? "" : `, worse in ${String(worse)}`}`,
    open: (caller: string) => `Open: ${caller}`,
    side: (name: string, score: number) => `${name}, ${String(score)}`,
    /** "On calls now" where there is no room for it. */
    shortNow: "Now",
    brief: "Change the brief",
    add: "Add caller",
    added: "Caller added.",
    errors: { ...calls.page.errors, not_found: "No kind of call at this link." },
  },
  missing: "No kind of call at this link.",
  /** An answer or a line the draft added. */
  new: "New",
  change: "Change",
  changeLabel: (part: string) => `Change: ${part}`,
  save: "Save",
  remove: "Remove",
  addAnswer: "Add answer",
  answer: { name: "Answer", type: "Type", choices: "Choices" },
  addLine: "Add line",
  line: { question: "Question", yesWhen: "Yes when" },
  removing: {
    answer: {
      asks: "Remove this answer?",
      body: "Calls stop finding it out once the draft is approved. Past calls keep theirs.",
      again: "Remove the answer again to take it out.",
    },
    line: {
      asks: "Remove this line?",
      body: "Calls stop being scored by it once the draft is approved. Past calls keep their scores.",
      again: "Remove the line again to take it out.",
    },
    no: "Keep it",
  },
  more: "More",
  discard: {
    button: "Discard draft",
    asks: (many: number) => `Discard ${changes(many)}?`,
    body: "Calls go on with the approved version.",
    /** Where calls do not go by it yet. */
    stays: "The approved version stays.",
    no: (many: number) => (many === 1 ? "Keep it" : "Keep them"),
    done: "Draft discarded.",
  },
  retire: {
    button: "Retire",
    asks: (name: string) => `Retire ${name}?`,
    body: "No new step can use it. Its calls and scores stay, and it can be brought back.",
    no: "Keep it",
    done: "Retired.",
    keeps: (name: string) => `${name} answers our number, so it can’t be retired.`,
    /** After the names of the flows that use it. */
    used: (many: number) => (many === 1 ? " uses this kind. Change it first." : " use this kind. Change them first."),
  },
  restore: {
    button: "Bring back",
    done: "Brought back.",
    /** After the names of the library files its calls would go by. */
    files: (many: number) =>
      many === 1 ? " is retired. Bring it back first." : " are retired. Bring them back first.",
  },
  approve: {
    button: "Approve",
    title: "Approve changes",
    anyway: "Approve anyway",
    done: "Approved. Calls use it in a few minutes.",
    /** While the call provider does not answer, nobody can say when. */
    doneAlone: "Approved.",
    /** Who changed the draft last, and when: "3 changes, the last by Neha, today, 4:05 pm". */
    by: (many: number, who: string, at: string, today: string) =>
      `${many === 1 ? "1 change by" : `${changes(many)}, the last by`} ${who}, ${
        isToday(at, today) ? "today" : plainDay(indiaDate(at))
      }, ${clockOf(at)}`,
    notTested: "Not tested since these changes",
    neverTested: "Not tested yet",
    tries: "Tries",
    keep: "Keep changing",
    /** After what those rung came to: "One not rung." */
    left: (many: number) => `${capital(inWords(many))} not rung.`,
    averages: ({ now, next }: { now: number; next: number }, many: number) =>
      `New ${String(next)}, on calls now ${String(now)}${many === 1 ? "" : `, over the ${inWords(many)}`}`,
    /** A caller that holds it up: "Busy, call later: 70, was 80." */
    fell: (caller: string, { next, now, broken, why }: Pick<Tried, "next" | "now" | "broken" | "why">) =>
      [
        `${caller}: ${String(next?.score ?? 0)}${now === null ? "" : `, was ${String(now.score)}`}.`,
        ...broken.map((rule) => `Rule broken: ${rule}.`),
        why ?? "",
      ]
        .join(" ")
        .trim(),
    /** A test call ended between the reading and the press. */
    endedSince: "A test call ended while you read this. Read it first.",
    needed: {
      brief: "Brief",
      opening_en: "English opening line",
      opening_hi: "Hindi opening line",
      scorecard: "A line in the scorecard",
      model: "Model",
      voice: "Voice",
    } satisfies Record<Listed["missing"][number], string>,
    /** Of the one thing it waits for: "Write the brief before this is approved." */
    missingOne: (toDo: string) => `${toDo} before this is approved.`,
    missing: (names: readonly string[]) => `Write these before it can be approved: ${names.join(", ")}.`,
    /** After the names of the flows that branch on it; the answer's name is null where there are several. */
    held: (flows: number, answer: string | null) =>
      ` ${flows === 1 ? "has" : "have"} a branch on ${answer === null ? "answers these changes take out" : `“${answer}”`}. Change the ${
        flows === 1 ? "flow" : "flows"
      } first.`,
    /** After the names of the library files it uses that are retired. */
    files: (many: number) =>
      many === 1
        ? " is retired. Bring it back, or take it out of this kind."
        : " are retired. Bring them back, or take them out of this kind.",
    /** Before the name of the longest. */
    tooLong: (pages: number) =>
      keptWhole(`${TOO_LONG_TOGETHER}, by about ${counted(pages, "page", "pages")}. The longest is `),
    /** A part somebody changed as it was read. */
    changedBy: (part: string, who: string, at: string, today: string) =>
      `${part}, changed by ${who} ${atTime(at, today)}`,
  },
  /** What somebody did first, and what it means for what is asked now. */
  first: {
    someone: "Someone",
    changed: (who: string, parts: readonly KindChange["part"][], at: string | null, today: string) =>
      `${who} changed ${theParts(parts)} first${at === null ? "" : `, ${atTime(at, today)}`}.`,
    whileReading: (who: string, parts: readonly KindChange["part"][], at: string | null, today: string) =>
      `${who} changed ${theParts(parts)}${at === null ? "" : ` ${atTime(at, today)}`}, while you were reading.${
        // Changed and put back as it was: there is nothing to mark.
        parts.length === 0 ? "" : ` ${areMany(parts) ? "They are" : "It is"} marked below.`
      }`,
    approved: (who: string) => `${who} approved these changes first.`,
    /** They changed it since it was read, and approved that. */
    approvedChanged: (who: string, parts: readonly KindChange["part"][], at: string, today: string) =>
      `${who} changed and approved ${theParts(parts)} first, ${atTime(at, today)}.`,
    discarded: "Someone discarded these changes first.",
    retired: (who: string) => `${who} retired this kind first.`,
    team: (team: string) => `${team} has this kind now, so only they can change it.`,
    replace: (parts: readonly KindChange["part"][]) =>
      `Save again to put yours in ${areMany(parts) ? "their" : "its"} place.`,
    addYours: "Save again to add yours.",
    putBack: "Save again to put it back.",
    addAgain: "Add it again to put it with theirs.",
    lookAgain: "Look again before you go on.",
    theirs: (who: string, part: KindChange["part"]) => `${who}’s ${nouns[part]}`,
    /** Over what stands of a part once a draft was let go, as nobody is named. */
    stands: (part: KindChange["part"], isOnCalls: boolean) =>
      `${isOnCalls ? "On calls now" : "Approved"}: ${nouns[part]}`,
  },
  /** Its agent at the call provider, which says the words approved once it is up to date. */
  agent: {
    updating: "Updating",
    gettingReady: "Getting ready",
    notUpdated: "Not updated",
    upToDate: (at: string, today: string) => `Up to date, ${timeOrDay(at, today)}`,
    before: "Calls use the words before",
    waits: "Calls wait for it",
    late: (since: string, today: string) =>
      keptWhole(`The call provider hasn’t answered since ${timeOrDay(since, today)}. We try again every 15 minutes.`),
    /** Over a draft, which it was not: "The call provider refused the approved words at 4:12 pm." */
    refused: (at: string, today: string, hasDraft: boolean) =>
      `The call provider refused ${hasDraft ? "the approved" : "these"} words ${atTime(at, today)}.`,
    refusedAgain: (at: string, today: string, hasDraft: boolean) =>
      hasDraft
        ? `The call provider refused the approved words again ${atTime(at, today)}.`
        : `Refused again ${atTime(at, today)}.`,
    tryAgain: "Try again",
    toDo: {
      refused: "Refused by the call provider",
      tooLong: TOO_LONG_TOGETHER,
      outside: "See what changed outside",
    },
    /** Something of it changed at the call provider, and ours put back; `at` is null until ours is. */
    outside: {
      title: "Changed outside the console",
      says: (at: string | null, today: string) =>
        `Changed outside the console, and ${at === null ? "being put back" : `put back ${dayAndClock(at, today)}`}.`,
      see: "See what changed",
      putBack: "Put back",
      putBackAt: (at: string | null, today: string) => (at === null ? "Not yet" : capital(dayAndClock(at, today))),
      use: "Use as a draft",
      asks: "Use as a draft?",
      replaces: (parts: readonly KindChange["part"][]) =>
        `It takes the place of ${theParts(parts)} in the draft there now.`,
      no: "Not now",
    },
  },
  add: "Add kind",
  name: "Name",
  team: "Reviewed by",
  copyFrom: "Copy from",
  nothing: "Nothing",
  errors: {
    name: "Name the kind.",
    twice: "There is a kind called that already.",
    length: "Give it a shorter name.",
    copy_from: "That kind is gone. Choose another.",
    not_permitted: "Another team has these kinds. Ask its manager.",
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    internal_error: UNCONFIRMED,
    unknown: FAILED,
  },
  /** Of a change to a kind: by its box and why, "name_twice", else by why alone, "price". */
  changeErrors: {
    ...callSaid.errors,
    needs_name: "Put {first name} after a greeting, with a comma: “Hi {first name}, this is Asha”.",
    name_twice: "This call already finds that out.",
    name: "Name the answer.",
    choices: CHOICES,
    choices_empty: CHOICES,
    choices_twice: "That choice is there twice.",
    choices_too_many: "Too many choices for one answer.",
    question_empty: "Enter the question.",
    question_twice: "This scorecard already asks that.",
    question_length: "Give it a shorter question.",
    yes_when_empty: "Say what makes it a yes.",
    yes_when_length: "Say it in fewer words.",
    never_empty: "Give one or more, with commas between.",
    never_twice: "One of these is there twice.",
    never_too_many: "That’s more than one call can keep to.",
    scorecard_too_many: "That’s more lines than one scorecard can have.",
    low_below: "A whole number from 1 to 100.",
    library: "One of these files was just retired. Close this and open it again.",
    superseded: FAILED,
    in_use: FAILED,
    not_changeable: "This kind can’t be changed.",
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    internal_error: UNCONFIRMED,
    unknown: FAILED,
  } as Readonly<Record<string, string | undefined>>,
};
