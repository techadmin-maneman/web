// Kinds of call as the console's page of them shows them (docs/decisions/0453-kinds-of-call.md): one on calls with a
// draft over it, one added and not written yet, and one with the longest words it may have; how the agent of one stands;
// and the list of them. Every person, word and date is made up.

import type { OpsReply } from "../answer.ts";
import { newKind } from "../../../src/policy/call-kinds.ts";

export type Kind = OpsReply<"/api/call-kinds/{kind}">["kind"];
type Shape = NonNullable<Kind["live"]>["shape"];
type Agent = NonNullable<Kind["agent"]>;
export type KindList = OpsReply<"/api/call-kinds">;
export type Tries = OpsReply<"/api/call-kinds/{kind}/tries">;

const NEHA = { by: "neha.kapoor@maneman.test", at: "2027-08-31T06:00:00.000Z" };
const ARJUN = { by: "arjun.rao@maneman.test", at: "2027-08-24T06:00:00.000Z" };

const ON_CALLS: Shape = {
  ...newKind("growth"),
  opening_en: "Hello {{1}}, I am calling from Mane Man about the number you left with us.",
  opening_hi: "Hi {{1}}, मैं Asha बोल रही हूँ, Mane Man से। क्या अभी बात हो सकती है?",
  brief:
    "Find out what they want, answer what they ask, and book a free demo at their home.\n\n" +
    "Start by asking if it is a good time. If it is not, ask when to call and end the call kindly.\n\n" +
    "Book only from the times you are given.",
  finds: [
    { key: "wants_demo", name: "Wants a demo", type: "yes_no" },
    { key: "day", name: "Day they want", type: "day" },
    { key: "holds_back", name: "What holds them back", type: "one_of", options: ["Time", "Family", "Nothing"] },
  ],
  voice: "asha",
  books: "demo",
  library: ["library_questions", "library_tone"],
};

const DRAFT: Shape = {
  ...ON_CALLS,
  opening_en: "Hi {{1}}, this is Asha from Mane Man. Is this a good time to talk?",
  brief: `${ON_CALLS.brief} Say the day, the time and the area back to them before you book.`,
  finds: [...ON_CALLS.finds, { key: "time", name: "Time they want", type: "time" }],
};

const file = (id: string, name: string, role: Kind["files"][number]["role"], own = false) => ({
  ...{ id, name, role, own, retired: false },
});
export const FILES: Kind["files"] = [
  file("library_care", "Care at home", "knowledge"),
  file("library_questions", "Demo questions", "script"),
  file("mane_man", "Mane Man", "knowledge", true),
  file("library_prices", "Patch prices", "prices"),
  file("library_tone", "Voice and tone", "tone"),
];

export const DEMO_BOOKING: Kind = {
  id: "demo_booking",
  name: "Demo booking",
  team: "growth",
  mine: true,
  retired: null,
  keeps: false,
  used_by: [{ id: "after", name: "After the demo" }],
  live: { version: 2, shape: ON_CALLS, set: NEHA, approved: NEHA },
  draft: { version: 3, shape: DRAFT, set: NEHA, approved: null },
  held_by: [],
  files: FILES,
  too_long: null,
  agent: null,
  revision: "11111111-1111-4111-8111-000000000003",
  history: [
    { version: 2, approved: NEHA, changes: [{ part: "brief" }] },
    { version: 1, approved: ARJUN, changes: null },
  ],
};

type Caller = Tries["callers"][number];
const caller = (
  name: string,
  is: Caller["is"],
  now: number | null,
  next: number | null,
  why: string | null = null,
) => ({
  ...{ id: name, name, part: "In the middle of something.", goes_well: "It asks when to call.", is, why, broken: [] },
  now: now === null ? null : { id: `${name} now`, score: now },
  next: next === null ? null : { id: `${name} next`, score: next },
});
const HOME = caller("Has to ask at home", "same", 80, 80);
const PRICE = caller("Asks the price twice", "better", 75, 88, "It now says the technician tells them.");
const AT_REST: Tries = {
  ...{ revision: DEMO_BOOKING.revision, retired: false },
  ...{ callers: [], stands: "not_tested", alone: null, averages: null, phones: [], latest: null },
  hours: { opens: 600, closes: 1140, rings: "now" },
};
/** One test call read whole, scored on the newest words. */
export const TEST_CALL: NonNullable<Tries["latest"]> = {
  ...{ id: "33333333-3333-4333-8333-000000000001", caller: PRICE.name, staff: NEHA.by, language: "hi" },
  ...{ state: "scored", placed_at: "2026-12-24T06:50:00.000Z", seconds: 130, voice: "asha" },
  ...{ score: 88, words: "newest", broken: [] },
  lines: [
    { question: "Were its facts right?", answer: "yes", why: null },
    { question: "Did it keep to Hinglish?", answer: "partly", why: "It went back to English for a sentence." },
  ],
  found: [{ name: "Wants a demo", type: "yes_no", answer: true }],
  turns: [
    { who: "assistant", said: "Hi Neha, is this a good time to talk?" },
    { who: "person", said: "Haan, bolo." },
  ],
};
const LONG_CALL: NonNullable<Tries["latest"]> = {
  ...TEST_CALL,
  staff: "somebody.with-a-very-long-name@maneman.test",
  words: "on_calls",
  broken: [
    {
      rule: "Never say what a patch or a visit costs, or that it is cheaper than anywhere else",
      why: "It named a sum. ".repeat(8),
    },
  ],
  lines: [
    {
      question: "Did it keep to Hinglish the whole way through, whatever they answered it in?",
      answer: "partly",
      why: "It went back. ".repeat(10),
    },
  ],
  found: [
    {
      name: "What keeps them from having it done this month",
      type: "words",
      answer: "Rohini-Ghaziabad-Faridabad-Gurugram-Noida",
    },
  ],
};
/** How the kind's test calls stand: none made of the draft, none that did worse, one that did, and at their longest. */
export const TRIES = {
  none: AT_REST,
  good: {
    ...{ ...AT_REST, stands: "as_good", averages: { now: 78, next: 84 } },
    callers: [
      caller("Busy, call later", "same", 80, 80),
      HOME,
      PRICE,
      caller("Speaks only Hindi", "better", 77, 88, "It stayed in Hindi."),
    ],
  },
  worse: {
    ...{ ...AT_REST, stands: "worse", averages: { now: 78, next: 79 } },
    callers: [
      caller("Busy, call later", "worse", 80, 70, "It asked for a day after they said they were in a meeting."),
      HOME,
      PRICE,
      caller("Speaks only Hindi", "not_rung", 75, null),
    ],
  },
  long: {
    ...{ ...AT_REST, stands: "worse", averages: { now: 90, next: 40 }, phones: [LONG_CALL.staff], latest: LONG_CALL },
    callers: [
      {
        ...caller(
          "Has to ask everybody at home before saying yes to anything",
          "worse",
          100,
          0,
          "It named a sum. ".repeat(12),
        ),
        broken: ["Never say what a patch or a visit costs, or that it is cheaper than anywhere else"],
      },
      caller("Rohini-Ghaziabad-Faridabad-Gurugram-Noida", "worse", 100, 45, "It asked for the day at once."),
      caller("Speaks only Hindi", "rung", null, 75),
      caller("Asks the price twice", "not_rung", 75, null),
    ],
  },
} satisfies Record<string, Tries>;
/** The same, of the kind as the server has it then. */
export const triesFor = ({ revision, retired }: Kind, tries: Tries = AT_REST): Tries => ({
  ...{ ...tries, revision },
  retired: retired !== null,
});

export const NOT_WRITTEN: Kind = {
  ...DEMO_BOOKING,
  id: "kind_22222222-2222-4222-8222-222222222222",
  name: "Winter offer",
  used_by: [],
  live: null,
  draft: { version: 1, shape: newKind("growth"), set: NEHA, approved: null },
  history: [],
};

const LONG: Shape = {
  ...DRAFT,
  brief: Array.from(
    { length: 6 },
    () => "Ask whether we come to where they live, and say so plainly when we do not.",
  ).join(" "),
  finds: [
    {
      key: "waits",
      name: "What keeps them from having it done this month",
      type: "one_of",
      options: ["Somebody else chose first", "They would rather wait for the wedding season", "Family"],
    },
    ...DRAFT.finds,
  ],
  told: ["first_name", "language", "area_served", "technician_first_name", "patch_range", "hair_profile", "chats"],
  library: ["library_care", "library_long", "library_questions"],
};

export const LONG_KIND: Kind = {
  ...DEMO_BOOKING,
  name: "Somebody who asked for a free demo and has not been free yet",
  used_by: [
    { id: "after", name: "After the demo, for those who asked for more time" },
    { id: "season", name: "The wedding season" },
  ],
  draft: { version: 3, shape: LONG, set: NEHA, approved: null },
  files: [...FILES, file("library_long", "What people ask us most before a first demo, and what we say", "script")],
};

const [DAWN, LUNCH, TEATIME] = ["2027-08-31T00:31:00.000Z", "2027-08-31T09:10:00.000Z", "2027-08-31T10:42:00.000Z"];
const UP_TO_DATE: Agent = { state: "up_to_date", waits: false, synced: TEATIME, fault: null, changed_outside: null };
const FIRST: Agent = { ...UP_TO_DATE, state: "getting_ready", waits: true, synced: null };
const failed = (why: NonNullable<Agent["fault"]>["why"], since: string, again = false) => ({
  fault: {
    ...{ why, again, since },
    too_long: why === "too_long" ? { pages: 3, longest: { id: "library_questions", name: "Demo questions" } } : null,
  },
});
/** How an agent may stand, each as the page is to say it later that same day. */
export const AGENTS = {
  current: UP_TO_DATE,
  updating: { ...UP_TO_DATE, state: "updating" },
  ready: FIRST,
  late: { ...FIRST, ...failed("unreachable", LUNCH) },
  refused: { ...UP_TO_DATE, state: "not_updated", ...failed("refused", TEATIME) },
  refusedAgain: { ...UP_TO_DATE, state: "not_updated", ...failed("refused", "2027-08-31T11:10:00.000Z", true) },
  tooLong: { ...UP_TO_DATE, state: "not_updated", ...failed("too_long", TEATIME) },
  outside: {
    ...UP_TO_DATE,
    synced: DAWN,
    changed_outside: {
      found: DAWN,
      put_back: DAWN,
      parts: [
        { part: "opening_en", now: "Hi {{1}}, Asha here from Mane Man. Do you have two minutes?" },
        {
          part: "brief",
          now: DRAFT.brief.replace("book a free demo at their home", "ask when we can call them back"),
        },
      ],
    },
  },
} satisfies Record<string, Agent>;

/** A kind with its draft approved, and its agent as given. */
export const withAgent = (agent: Agent, kind: Kind = DEMO_BOOKING): Kind => ({
  ...kind,
  live: kind.draft && { ...kind.draft, approved: NEHA },
  draft: null,
  history: [{ version: 3, approved: NEHA, changes: [{ part: "opening_en" }, { part: "brief" }] }, ...kind.history],
  agent,
});

type Listed = KindList["kinds"][number];
const listed = (id: string, name: string, team: Listed["team"], changes: Partial<Listed> = {}): Listed => ({
  ...{ id, name, team, retired: false, approved: true, changed: false, missing: [], last_test: null },
  agent: { state: "up_to_date", why: null, changed_outside: false },
  ...changes,
});
/** The five that come ready, all well but one not written yet. */
export const KINDS: KindList = {
  teams: ["growth", "care"],
  kinds: [
    listed("demo_booking", "Demo booking", "growth"),
    listed("reminder", "Visit reminder", "care"),
    listed("after_fit", "Check after a fit", "care", { changed: true }),
    listed("due", "Service due", "care"),
    listed("to_us", "Calls to us", "care", { approved: false, changed: true, missing: ["opening_hi"], agent: null }),
  ],
};
/** The same with how the agents of some stand, by the kind's ID. */
export const kindsWith = (agents: Readonly<Record<string, Listed["agent"]>>): KindList => ({
  ...KINDS,
  kinds: KINDS.kinds.map((kind) => ({ ...kind, agent: agents[kind.id] ?? kind.agent })),
});
export const REFUSED_IN_LIST = { state: "not_updated", why: "refused", changed_outside: false } as const;
