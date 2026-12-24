// A message's words as its drawer shows them, from the server's answer (apps/ops/src/flows/message-said.ts). All made up.

import { describe, expect, it } from "vitest";
import { said as copy } from "../../../../apps/ops/src/content/said.ts";
import { backAsks, pastOf, shownOf, standsOf, type MessageWords } from "../../../../apps/ops/src/flows/message-said.ts";

const button = (label: string) => ({ kind: "stop" as const, label, locked: false });
const words = (text: string, label = "Stop") => ({ text, buttons: [button(label)] });
const fresh = (text: string, label?: string) => ({
  ...words(text, label),
  ...{ status: "draft" as const, reason: null, set: null },
});

const message = (next: MessageWords["new"]): MessageWords => ({
  ...{ message: "visit_reminder_v1", locked: false, standing: next === null ? null : "draft", submits: true },
  going: { en: words("Hi {{1}}."), hi: words("नमस्ते {{1}}।"), approved: null, revision: null },
  new: next,
  ...{ history: [], hindi_buttons: null, revision: null, longest: { text: 550, label: 25 } },
  details: [{ number: 1, name: "first name", en: "Rohan", hi: "रोहन" }],
});
const changed = (en: ReturnType<typeof fresh> | null, hi: ReturnType<typeof fresh> | null) =>
  shownOf(message({ en, hi, approved: null, went_out: null })).changed;

describe("where a message's new words stand", () => {
  type New = NonNullable<MessageWords["new"]>;
  const [en, hi] = [fresh("Hello {{1}}."), fresh("नमस्कार {{1}}।")];
  const says = (standing: MessageWords["standing"], next: Partial<New>) => {
    const { note, opensOn } = standsOf({
      ...message({ en, hi, approved: null, went_out: null, ...next }),
      standing,
    });
    return [note?.tone, note?.words, opensOn];
  };
  const refused = { ...hi, status: "refused" as const, reason: "it was deleted there" };

  it("tells of the language WhatsApp refused before the one it never got", () => {
    const lost = { ...en, status: "not_received" as const };
    expect(says("refused", { en: lost, hi: refused })).toEqual([
      "warning",
      copy.notes.refused("Hindi", refused.reason),
      "hi",
    ]);
    expect(says("not_received", { en: lost })).toEqual(["warning", copy.notes.lost("English"), "en"]);
  });

  it("is said as they are written and wait", () => {
    expect(standsOf(message(null))).toEqual({ note: null });
    expect(says("draft", {})).toEqual(["info", copy.notes.draft, undefined]);
    expect(says("draft", { hi: null })).toEqual(["warning", copy.approve.missing, undefined]);
    expect(says("draft", { hi: fresh("नमस्ते {{1}}।") })[1]).toBe("The English has changed and the Hindi hasn’t.");
    expect(says("draft", { en: fresh("Hi {{1}}.") })[1]).toBe("The Hindi has changed and the English hasn’t.");
    expect(says("with_whatsapp", {})).toEqual(["info", copy.notes.waits, undefined]);
    expect(says("unreadable", {})).toEqual(["warning", copy.notes.unread, undefined]);
  });

  it("doesn't wait for WhatsApp where no words are sent to it", () => {
    const here = { ...message({ en, hi, approved: null, went_out: null }), standing: "approved" as const };
    expect(standsOf(here).note?.words).toBe(copy.notes.waits);
    expect(standsOf({ ...here, submits: false }).note).toEqual({ tone: "info", words: copy.notes.stays });
    const going = { ...here.going, en: null, hi: null };
    expect(standsOf({ ...here, submits: false, going }).note?.words).toBe(copy.notes.first.stays);
  });

  it("speaks of no old words where a message has none", () => {
    const first = (standing: MessageWords["standing"], next: Partial<New> = {}) => {
      const now = message({ en, hi, approved: null, went_out: null, ...next });
      return standsOf({ ...now, going: { ...now.going, en: null, hi: null }, standing }).note?.words;
    };
    const { first: notes } = copy.notes;
    expect(first("draft")).toBe(notes.draft);
    expect(first("with_whatsapp")).toBe(notes.waits);
    expect(first("refused", { hi: refused })).toBe(notes.refused("Hindi", "it was deleted there"));
    expect(first("refused", { hi: refused, went_out: "2026-12-20T05:30:00.000Z" })).toBe(notes.taken("Hindi"));
    expect(first("refused", { en: { ...en, status: "promotional" } })).toBe(notes.promotional("English"));
    expect(JSON.stringify(notes)).not.toMatch(/old|before/i);
  });

  it("opens on the language WhatsApp won't send, and says why", () => {
    const why = "WhatsApp refused the Hindi: it was deleted there. Nothing has changed for clients.";
    expect(says("refused", { hi: refused })).toEqual(["warning", why, "hi"]);
    expect(says("refused", { hi: refused, went_out: "2026-12-20T05:30:00.000Z" })[1]).toBe(copy.notes.taken("Hindi"));
    expect(says("refused", { en: { ...en, status: "promotional" } })[2]).toBe("en");
    expect(says("not_received", { en: { ...en, status: "not_received" } })[1]).toBe(copy.notes.lost("English"));
  });
});

describe("the words a message has had", () => {
  const by = { by: "neha.kapoor@maneman.test", at: "2026-12-22T05:35:00.000Z" };
  const had = (hi: ReturnType<typeof words> | null, label = "Stop"): MessageWords => ({
    ...message(null),
    history: [
      { en: words("Hello {{1}}."), hi: words("नमस्कार {{1}}।"), approved: by },
      { en: words("Hi {{1}}.", label), hi, approved: null },
    ],
  });

  it("are told as they are typed, one not written as null", () => {
    expect(pastOf(had(null), "en").map(({ text }) => text)).toEqual(["Hello {first name}.", "Hi {first name}."]);
    expect(pastOf(had(null), "hi")[1]).toEqual({ approved: null, text: null });
  });

  it("tell a button's label where the versions differ in it", () => {
    const told = pastOf(had(null, "Stop these"), "en").map(({ text }) => text);
    expect(told).toEqual(["Hello {first name}.\nButton: Stop", "Hi {first name}.\nButton: Stop these"]);
  });

  it("are gone back to in the languages they had, any new ones on their way with them", () => {
    const both = had(words("नमस्ते {{1}}।"));
    const passed = "from the next message. WhatsApp has already passed them.";
    expect(backAsks(both)).toBe(`In English and Hindi, ${passed}`);
    expect(backAsks(had(null))).toBe(`In English alone, ${passed}`);
    expect(backAsks({ ...both, standing: "draft" })).toBe(`In English and Hindi, ${passed}`);
    expect(backAsks({ ...both, standing: "with_whatsapp" })).toBe(
      `In English and Hindi, ${passed} The new words go too.`,
    );
  });
});

describe("a message's words in its drawer", () => {
  it("are those going out alone where there are no new ones", () => {
    expect(shownOf(message(null))).toEqual({
      look: "read",
      details: [{ mark: "{{1}}", name: "first name", en: "Rohan", hi: "रोहन" }],
      longest: 550,
      now: { en: "Hi {{1}}.", hi: "नमस्ते {{1}}।" },
      next: null,
      changed: { en: false, hi: false },
    });
  });

  it("say which language changed, by its text or a button, and not one that is missing", () => {
    expect(changed(fresh("Hello {{1}}."), fresh("नमस्ते {{1}}।"))).toEqual({ en: true, hi: false });
    expect(changed(fresh("Hi {{1}}.", "No more"), null)).toEqual({ en: true, hi: false });
  });

  // Nobody set the Hindi, yet it is not what goes out since ops went back.
  it("count a language carried over from words since let go as changed", () => {
    expect(changed(fresh("Hi {{1}}."), fresh("नमस्कार {{1}}।"))).toEqual({ en: false, hi: true });
  });
});
