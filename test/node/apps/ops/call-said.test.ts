// A call's words as its drawer shows them (apps/ops/src/flows/call-said.ts): where the new ones stand, which language
// they change, and the ones before. All made up.

import { describe, expect, it } from "vitest";
import { callSaid } from "../../../../apps/ops/src/content/call-said.ts";
import { said } from "../../../../apps/ops/src/content/said.ts";
import {
  hasBoth,
  movedWords,
  overWords,
  pastOf,
  shownOf,
  type CallStanding,
} from "../../../../apps/ops/src/flows/call-said.ts";
import { kindsNamed } from "../../../../apps/ops/src/flows/finds.ts";
import { CALL_KINDS } from "./flow-reads.ts";

const saying = (en: string, hi = "नमस्ते {{1}}।", tries = 3) => ({
  script: { en, hi },
  asks: [],
  tries,
  hours_apart: 2,
  longest: { days: 1 },
});
const BY = { by: "asha.nair@maneman.test", at: "2026-12-01T05:30:00.000Z" };
const ONE = { words: saying("Hello {{1}}."), approved: BY, revision: "one" };
const next = (words: ReturnType<typeof saying>) => ({ words, set: BY, approved: null, revision: "two" });
const standing = (more: Partial<CallStanding> = {}): CallStanding => ({
  locked: false,
  going: ONE,
  new: null,
  standing: null,
  leaves: null,
  history: [ONE],
  revision: "one",
  longest: { script: 2000, name: 80 },
  calls_on: true,
  ...more,
});
const draft = (words: ReturnType<typeof saying>, more: Partial<CallStanding> = {}) =>
  standing({ new: next(words), standing: "draft", ...more });

describe("a call's words in its drawer", () => {
  it("say nothing of new ones where there are none", () => {
    expect(shownOf(standing())).toMatchObject({ look: "heard", next: null, note: null, now: { en: "Hello {{1}}." } });
  });

  it("tell which language changed, and neither where only what is found out or the tries did", () => {
    const one = shownOf(draft(saying("Hi {{1}}.")));
    expect(one.changed).toEqual({ en: true, hi: false });
    expect(one.note).toEqual({ tone: "warning", words: said.notes.one("English", "Hindi") });
    const neither = shownOf(draft(saying("Hello {{1}}.", undefined, 2)));
    expect(neither.changed).toEqual({ en: false, hi: false });
    expect(neither.note).toEqual({ tone: "info", words: callSaid.notes.draft });
  });

  it("wait on the Hindi, then on the flow being published", () => {
    const missing = draft(saying("Hi {{1}}.", ""));
    expect([shownOf(missing).next?.hi, hasBoth(missing)]).toEqual([null, false]);
    expect(shownOf(missing).note?.words).toBe(said.approve.missing);
    const approved = standing({ new: { ...next(saying("Hi {{1}}.")), approved: BY }, standing: "approved" });
    expect(shownOf(approved).note).toEqual({ tone: "info", words: callSaid.notes.approved });
    expect(shownOf({ ...approved, going: null }).note?.words).toBe(callSaid.notes.firstApproved);
  });

  it("name a language alone as changed only where nothing they share changed too", () => {
    const later = { by: "karan.sethi@maneman.test", at: "2026-12-01T06:00:00.000Z" };
    const [asked, english] = [draft(saying("Hi {{1}}.")), saying("Hey {{1}}.")];
    const moved = (words: typeof english) => movedWords(draft(words, { new: { ...next(words), set: later } }), asked);
    expect(moved(english)).toContain("changed the English");
    expect(moved({ ...english, tries: 2 })).toBe(said.approve.moved);
    expect(moved(saying("Hi {{1}}.", undefined, 2))).toBe(said.approve.moved);
  });

  it("are told as approved or discarded by the whole of them, their tries among them", () => {
    const [early, late] = ["2026-12-01T05:00:00.000Z", "2026-12-01T06:00:00.000Z"].map((at) => ({ by: BY.by, at }));
    const asked = draft(saying("Hi {{1}}.", undefined, 2));
    const waiting = (words: ReturnType<typeof saying>, approved: typeof BY | undefined) =>
      standing({ new: { ...next(words), approved: approved ?? BY, revision: "three" }, standing: "approved" });
    expect(overWords(waiting(saying("Hi {{1}}.", undefined, 2), late), asked)).toBe(said.approve.approved);
    // The same script with other tries, approved before these were written: these went, and those are left.
    expect(overWords(waiting(saying("Hi {{1}}."), early), asked)).toBe(said.approve.discarded);
    expect(overWords(waiting(saying("Hi {{1}}."), late), asked)).toBe(said.discard.moved);
    expect(overWords(standing(), asked)).toBe(said.approve.discarded);
    const heard = { words: saying("Hi {{1}}.", undefined, 2), approved: late ?? BY, revision: "three" };
    expect(overWords(standing({ going: heard }), asked)).toBe(said.approve.approved);
  });

  it("have the ones before as they are typed", () => {
    expect(pastOf(standing(), "en", CALL_KINDS)).toEqual([{ approved: BY, text: "Hello {first name}.", shared: [] }]);
  });

  it("have under them what both languages share, only where the versions differ in it", () => {
    const [now, before] = [saying("Hello {{1}}."), saying("Hello {{1}}.", undefined, 2)];
    const history = (older: Partial<typeof before>) => [ONE, { ...ONE, words: { ...before, ...older } }];
    const shared = (older: Partial<typeof before>) =>
      pastOf(standing({ history: history(older) }), "hi", CALL_KINDS).map((past) => past.shared);
    expect(shared({})).toEqual([["Tries: 3 at most, 2 hours apart"], ["Tries: 2 at most, 2 hours apart"]]);
    expect(shared({ tries: now.tries, longest: { days: 2 } })).toEqual([
      ["How late: Up to a day later"],
      ["How late: Up to 2 days later"],
    ]);
    const asks: CallStanding["history"][number]["words"]["asks"] = [
      { key: "demo", name: "Wants a demo", type: "yes_no" },
      { key: "day", name: "Day that suits", type: "day" },
    ];
    expect(pastOf(standing({ history: [{ ...ONE, words: { ...now, asks } }, ONE] }), "en", CALL_KINDS)).toMatchObject([
      { shared: ["To find out:\nWants a demo: Yes or no\nDay that suits: A day"] },
      { shared: ["To find out: Nothing"] },
    ]);
  });

  it("have the kind each was of, where that differs, and that one had none", () => {
    const of = (call_kind?: string) => ({ ...ONE, words: { ...ONE.words, ...(call_kind && { call_kind }) } });
    const kinds = pastOf(standing({ history: [of("service"), of("demo"), of()] }), "en", CALL_KINDS);
    expect(kinds.map(({ shared }) => shared)).toEqual([
      ["Kind of call: Service due"],
      ["Kind of call: Demo booking"],
      ["Kind of call: Not chosen"],
    ]);
  });

  it("have a kind retired since by its name, and as retired", () => {
    const of = (call_kind?: string) => ({ ...ONE, words: { ...ONE.words, ...(call_kind && { call_kind }) } });
    const named = kindsNamed({ call_kinds: CALL_KINDS, retired_kinds: [{ id: "old", name: "First hello" }] });
    const past = pastOf(standing({ history: [of("demo"), of("old"), of()] }), "en", named);
    expect(past.map(({ shared }) => shared)).toEqual([
      ["Kind of call: Demo booking"],
      ["Kind of call: First hello, retired"],
      ["Kind of call: Not chosen"],
    ]);
  });

  it("have answers on lines of their own, one alone too, and a line clear of what follows them", () => {
    const words = saying("Hello {{1}}.", undefined, 2);
    const asks: CallStanding["history"][number]["words"]["asks"] = [
      { key: "demo", name: "Wants a demo", type: "yes_no" },
    ];
    const [now, before] = pastOf(standing({ history: [{ ...ONE, words: { ...words, asks } }, ONE] }), "en", CALL_KINDS);
    expect(now?.shared?.join("\n")).toBe("To find out:\nWants a demo: Yes or no\n\nTries: 2 at most, 2 hours apart");
    expect(before?.shared?.join("\n")).toBe("To find out: Nothing\nTries: 3 at most, 2 hours apart");
  });
});
