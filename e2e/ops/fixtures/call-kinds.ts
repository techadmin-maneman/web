// Kinds of call as the console's page of them shows them (docs/decisions/0453-kinds-of-call.md): one on calls with a
// draft over it, one added and not written yet, and one with the longest words it may have. Every person, word and date is made up.

import type { OpsReply } from "../answer.ts";
import { newKind } from "../../../src/policy/call-kinds.ts";

export type Kind = OpsReply<"/api/call-kinds/{kind}">["kind"];
type Shape = NonNullable<Kind["live"]>["shape"];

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
};

const DRAFT: Shape = {
  ...ON_CALLS,
  opening_en: "Hi {{1}}, this is Asha from Mane Man. Is this a good time to talk?",
  brief: `${ON_CALLS.brief} Say the day, the time and the area back to them before you book.`,
  finds: [...ON_CALLS.finds, { key: "time", name: "Time they want", type: "time" }],
};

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
  revision: "11111111-1111-4111-8111-000000000003",
  history: [
    { version: 2, approved: NEHA, changes: [{ part: "brief" }] },
    { version: 1, approved: ARJUN, changes: null },
  ],
};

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
};

export const LONG_KIND: Kind = {
  ...DEMO_BOOKING,
  name: "Somebody who asked for a free demo and has not been free yet",
  used_by: [
    { id: "after", name: "After the demo, for those who asked for more time" },
    { id: "season", name: "The wedding season" },
  ],
  draft: { version: 3, shape: LONG, set: NEHA, approved: null },
};
