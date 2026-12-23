// A message's words as its drawer shows them, from the server's answer (apps/ops/src/flows/message-said.ts). All made up.

import { describe, expect, it } from "vitest";
import { shownOf, type MessageWords } from "../../../../apps/ops/src/flows/message-said.ts";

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
  ...{ hindi_buttons: null, revision: null, longest: { text: 550, label: 25 } },
  details: [{ number: 1, name: "first name", en: "Rohan", hi: "रोहन" }],
});
const changed = (en: ReturnType<typeof fresh> | null, hi: ReturnType<typeof fresh> | null) =>
  shownOf(message({ en, hi, approved: null, went_out: null })).changed;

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
