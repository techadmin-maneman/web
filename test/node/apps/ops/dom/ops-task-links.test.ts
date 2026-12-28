// Where a task leads in the console (apps/ops/src/lib/task-links.ts): the client's page on the tab the task is about, and
// the row it is decided on.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../../../../apps/ops/src/api.ts";
import { CLIENT_TABS } from "../../../../../apps/ops/src/route.ts";
import { nameIn } from "../../../../../apps/ops/src/lib/chat-called.ts";
import { decidedAt, subjectOf, taskClientPath, taskTabOf } from "../../../../../apps/ops/src/lib/task-links.ts";
import { booksFrom } from "../../../../../apps/ops/src/tasks/BookFromTask.tsx";
import { callsFrom } from "../../../../../apps/ops/src/tasks/CallClient.tsx";
import { subOf } from "../../../../../apps/ops/src/tasks/task-subs.ts";
import { TASK_GROUPS } from "../../../../../src/policy/tasks.ts";
import { plain } from "../../../front-ends/plain-text.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-09-21T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const CLIENT = "22000000-0000-4000-8000-000000000001";

const task = (id: string): Task => ({
  id,
  person: { id: CLIENT, name: "Rohit Malhotra" },
  facts: { group: "grievance" },
  detail: null,
  since: "2027-09-21T06:00:00.000Z",
  due: "2027-09-23T06:00:00.000Z",
  owner: null,
});

// A bare link to a client opened their Pieces, whatever the task was about.
describe("where a task leads", () => {
  it("leads every group to a tab the client’s page has", () => {
    for (const group of TASK_GROUPS) {
      expect(CLIENT_TABS, group).toContain(taskTabOf(group));
    }
  });

  it("opens the client’s page on the tab the task is about", () => {
    expect(taskClientPath("first_fit_to_book", CLIENT)).toBe(`/clients/${CLIENT}/visits`);
    expect(taskClientPath("referral_review", CLIENT)).toBe(`/clients/${CLIENT}/visits`);
    expect(taskClientPath("replacement_order", CLIENT)).toBe(`/clients/${CLIENT}/pieces`);
    expect(taskClientPath("made_to_order_ask", CLIENT)).toBe(`/clients/${CLIENT}/pieces`);
    expect(taskClientPath("payment_owed", CLIENT)).toBe(`/clients/${CLIENT}/payments`);
    expect(taskClientPath("grievance", CLIENT)).toBe(`/clients/${CLIENT}/consents`);
    expect(taskClientPath("custom_order_to_send", CLIENT)).toBe(`/clients/${CLIENT}/pieces`);
    // Its fit is booked from the client's visits.
    expect(taskClientPath("custom_piece_to_fit", CLIENT)).toBe(`/clients/${CLIENT}/visits`);
  });

  it("leads a task decided in its own section to its row there, and one done on the client’s page nowhere else", () => {
    expect(decidedAt("number_change", task("94000000-0000-4000-8000-000000000001"))).toBe(
      "/number-changes#change-94000000-0000-4000-8000-000000000001",
    );
    expect(decidedAt("replacement_order", task("91000000-0000-4000-8000-000000000001"))).toBeNull();
  });

  it("leads what our assistant's call left Care to the call on their Timeline, with their number to call", () => {
    const person = { id: CLIENT, name: "Rohit Malhotra", mobile: "+919810000022" };
    for (const facts of [
      { group: "asked_for_person", note: null, to_us: false },
      { group: "call_not_known", to_us: false },
    ] as const) {
      const left = { ...task("call-1"), person, facts };
      expect(decidedAt(facts.group, left), facts.group).toBe(`/clients/${CLIENT}/timeline`);
      expect(callsFrom(left), facts.group).toBe("+919810000022");
    }
  });

  it("tells what the assistant noted of a call under its task, as a line and not a sentence", () => {
    const asked = (note: string | null) =>
      plain(
        subOf(
          { ...task("call-1"), facts: { group: "asked_for_person", note, to_us: false } },
          new Date("2027-09-22T06:00:00.000Z"),
        ),
      );
    expect(asked("Works on weekdays. Asks about the price.")).toBe("Works on weekdays. Asks about the price");
    expect(asked(null)).toBe("On a call from our assistant");
  });

  it("says of a call nobody can tell the end of whether they called us or our assistant called them", () => {
    const words = (to_us: boolean) =>
      plain(
        subOf({ ...task("call-1"), facts: { group: "call_not_known", to_us } }, new Date("2027-09-22T06:00:00.000Z")),
      );
    expect(words(true)).toBe("On a call to us");
    expect(words(false)).toBe("We don’t know how our assistant’s call went");
  });

  const TO = "2027-09-26T05:30:00.000Z";
  const line = (facts: Task["facts"]) =>
    plain(subOf({ ...task("call-1"), facts }, new Date("2027-09-22T06:00:00.000Z")));

  it("tells what they were told is booked, and books it from the row", () => {
    const facts = { group: "told_booked", to: TO, taken: true, no_calls: false } as const;
    expect(line(facts)).toBe("Demo, Sun 26 Sep, 11:00 am · the time went as they said yes");
    expect(line({ ...facts, taken: false, no_calls: true })).toBe(
      "Demo, Sun 26 Sep, 11:00 am · asked not to be called",
    );
    expect(decidedAt("told_booked", { ...task("call-1"), facts })).toBeNull();
    expect(booksFrom({ ...task("call-1"), facts })).toBe(true);
  });

  it("tells what they were told is moved, and leads to the visit, to all of theirs, or books one where they have none", () => {
    const visit = { id: "v-1", starts_at: "2027-09-25T05:30:00.000Z" };
    const about = { group: "told_moved", to: TO, kind: "service", has_visits: true, no_calls: false } as const;
    const one = { ...about, visit_id: "v-1", still: visit.starts_at };
    const several = { ...about, visit_id: null, still: null };
    const none = { ...several, has_visits: false };
    expect(line(one)).toBe("Service visit, still Sat 25 Sep, 11:00 am · said yes to Sun 26 Sep, 11:00 am");
    expect(line(several)).toBe("Service visit · said yes to Sun 26 Sep, 11:00 am");
    expect(line({ ...none, kind: null })).toBe("Said yes to Sun 26 Sep, 11:00 am");
    // The stop before the time, as a long line is cut at its end on their page.
    expect(line({ ...one, no_calls: true })).toBe(
      "Service visit, still Sat 25 Sep, 11:00 am · asked not to be called · said yes to Sun 26 Sep, 11:00 am",
    );
    const at = (left: Task) => [decidedAt("told_moved", left), booksFrom(left)];
    expect(at({ ...task("call-1"), visit, facts: one })).toEqual(["/dispatch?from=2027-09-25&visit=v-1", false]);
    expect(at({ ...task("call-1"), facts: several })).toEqual([`/clients/${CLIENT}/visits`, false]);
    expect(at({ ...task("call-1"), facts: none })).toEqual([null, true]);
  });

  it("names the provider of an erased person's calls once, however many it has", () => {
    const calls = ["ours 7c.1", "ours 8d", "another 9e"];
    const facts = { group: "erasure_follow_up", lead: "61", person: CLIENT, calls } as const;
    const words = plain(subOf({ ...task("call-1"), facts }, new Date("2027-09-22T06:00:00.000Z")));
    expect(words).toContain("Have Ours delete calls 7c.1, 8d. Have Another delete call 9e.");
  });

  it("leads a chat to Messages, and one asked from a number since left to the client’s own chats", () => {
    const chat = (left: boolean): Task => ({
      ...task("cv-1"),
      facts: { group: "unanswered_chat", mobile: "+919810000022", instagram: null, number_left: left },
    });
    expect(decidedAt("unanswered_chat", chat(false))).toBe("/messages");
    expect(decidedAt("unanswered_chat", chat(true))).toBe(`/clients/${CLIENT}/messages`);
  });
});

describe("a task about nobody, called by its visit", () => {
  const nobodys = (facts: Task["facts"]) => plain(subjectOf(facts.group, { ...task("a1"), person: null, facts }));

  it("is by the visit's own day where the task holds it, else the day it has waited from", () => {
    const visit = { group: "leave_conflict", technician: "Imran Khan", starts_at: "2027-09-28T05:30:00.000Z" } as const;
    expect(nobodys(visit)).toBe("Visit of Tue 28 Sep");
    expect(nobodys({ group: "no_show_decision", technician: "Imran Khan" })).toBe("Visit of Tue 21 Sep");
  });

  it("is by its number for a custom order whose client the reader may not see, said once", () => {
    const order = { group: "custom_order_to_send", order: 42, purchase_order: 7, purchase_order_id: "po-7" } as const;
    const facts = { ...order, approved: false };
    const now = new Date("2027-09-22T06:00:00.000Z");
    expect(nobodys(facts)).toBe("CU-0042");
    expect(plain(subOf({ ...task("a1"), person: null, facts }, now))).toBe("PO-0007 to approve and send");
    expect(plain(subOf({ ...task("a1"), facts }, now))).toBe("CU-0042 · PO-0007 to approve and send");
  });

  it("is by its hair patch or its visit for Supply chain's others whose client the reader may not see, said once", () => {
    const now = new Date("2027-09-22T06:00:00.000Z");
    const hidden = (facts: Task["facts"]) => [
      nobodys(facts),
      plain(subOf({ ...task("a1"), person: null, facts }, now)),
    ];
    const order = { group: "replacement_order", piece_code: "MM-STD-4417-K", due_on: "2027-10-17" } as const;
    expect(hidden({ ...order, no_contact: false })).toEqual(["MM-STD-4417-K", "Order by 23 Sep, replace by 17 Oct"]);
    expect(hidden({ group: "made_to_order_ask", kind: "replacement", name: "Mane Man Natural" })).toEqual([
      "Mane Man Natural",
      "Replacement",
    ]);
    const visit = { starts_at: "2027-09-28T05:30:00.000Z" } as const;
    const risk = { group: "stock_at_risk", consumable_code: null, name: null } as const;
    expect(nobodys({ ...risk, ...visit })).toBe("Visit of Tue 28 Sep");
    // An exit kept without the visit's start.
    expect(nobodys(risk)).toBe("Visit of Tue 21 Sep");
    const short = { group: "consumables_short", kind: "service", reason: "ran_out", technician: "Imran Khan" } as const;
    expect(nobodys({ ...short, ...visit, short: [] })).toBe("Visit of Tue 28 Sep");
  });
});

// The key a chat on Instagram is kept under was drawn as its task's name where the account had none.
describe("who a chat on Instagram is with (docs/decisions/0414-instagram-in-the-inbox.md)", () => {
  const KEY = "instagram:901000000000001";

  it("is the account, or that it is one, on a task for someone we don’t know", () => {
    const asked = (instagram: string | null, mobile = KEY) =>
      plain(
        subjectOf("unanswered_chat", {
          ...task("8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e"),
          ...{ person: null, facts: { group: "unanswered_chat", mobile, instagram } },
        }),
      );
    expect([asked("rahul.verma"), asked(""), asked(null, "+919810000001")]).toEqual([
      ...["rahul.verma", "Instagram account", "+91 98100 00001"],
    ]);
  });

  it("is the client once they have a name, and the account while they have none", () => {
    const named = (name: string) => nameIn({ person: { name }, mobile: KEY, instagram: "rahul.verma" });
    expect([named("Rahul Verma"), named("")]).toEqual(["Rahul Verma", "rahul.verma"]);
  });
});

describe("a fit guarantee claim (docs/decisions/0259-the-issue-log.md)", () => {
  const CHAT = "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e";
  const claim = (conversation: string | null, signOff: "signed" | null, photos: number): Task => ({
    ...task("c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f"),
    facts: {
      group: "fit_guarantee_claim",
      reference: "MM-ISS-0002",
      fitted_on: "2027-09-18",
      sign_off: signOff,
      conversation_id: conversation,
      photos,
      references: ["MM-ISS-0002"],
    },
  });

  it("leads to the client's chat, and nowhere while they have none", () => {
    expect(decidedAt("fit_guarantee_claim", claim(CHAT, "signed", 2))).toBe(`/messages#chat-${CHAT}`);
    expect(decidedAt("fit_guarantee_claim", claim(null, "signed", 2))).toBeNull();
  });

  it("reads its reference, the fit's day, where the sign-off stood and the photographs sent", () => {
    const now = new Date("2027-09-22T05:00:00.000Z");
    expect(plain(subOf(claim(CHAT, "signed", 2), now))).toBe(
      "MM-ISS-0002 · fitted 18 Sep 2027 · signed off · 2 photos",
    );
    expect(plain(subOf(claim(CHAT, null, 1), now))).toBe("MM-ISS-0002 · fitted 18 Sep 2027 · no sign-off · 1 photo");
    expect(plain(subOf(claim(CHAT, null, 0), now))).toBe("MM-ISS-0002 · fitted 18 Sep 2027 · no sign-off");
  });
});

describe("a low rating's task", () => {
  const low = (technician: string): Task => ({
    ...task("d4e5f6a7-b8c9-4d0e-8f1a-2b3c4d5e6f70"),
    facts: { group: "low_rating", kind: "service", stars: 2, technician, visited_on: "2027-09-20" },
  });

  it("reads the stars, the visit and its day, and whose job it was", () => {
    const now = new Date("2027-09-22T05:00:00.000Z");
    expect(plain(subOf(low("Imran Qureshi"), now))).toBe("2 of 5 stars · Service visit Mon 20 Sep · Imran Qureshi");
    expect(plain(subOf(low(""), now))).toBe("2 of 5 stars · Service visit Mon 20 Sep");
  });
});

describe("a task for a visit an add-on may make late", () => {
  const late = (minutes: number): Task => ({
    ...task("e5f6a7b8-c9d0-4e1f-8a2b-3c4d5e6f7a81"),
    facts: {
      group: "late_for_next_visit",
      kind: "service",
      starts_at: "2027-09-22T06:00:00.000Z",
      technician: "Imran Qureshi",
      minutes,
    },
  });

  it("keeps the next visit's time and the minutes late each on one line", () => {
    const now = new Date("2027-09-22T05:00:00.000Z");
    expect(subOf(late(25), now)).toBe("Service visit 11:30\u00a0am · Imran Qureshi may be 25\u00a0min late");
    expect(subOf(late(0), now)).toBe("Service visit 11:30\u00a0am · Imran Qureshi may be late");
  });
});

describe("a task for a visit not begun", () => {
  const notBegun = (technician: string): Task => ({
    ...task("f6a7b8c9-d0e1-4f2a-8b3c-4d5e6f7a8b92"),
    facts: { group: "visit_not_begun", kind: "service", starts_at: "2027-09-22T05:30:00.000Z", technician },
  });

  it("keeps the visit's start on one line", () => {
    const now = new Date("2027-09-22T06:00:00.000Z");
    expect(subOf(notBegun("Imran Qureshi"), now)).toBe("Service visit 11:00\u00a0am · Imran Qureshi");
    expect(subOf(notBegun(""), now)).toBe("Service visit 11:00\u00a0am");
  });
});
