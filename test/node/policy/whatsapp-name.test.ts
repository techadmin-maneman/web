// The name a person gave themselves on WhatsApp, as we keep it (src/policy/whatsapp-name.ts).

import { isPersonName, MOST_NAME_LENGTH } from "@maneman/web-kit/names";
import { describe, expect, it } from "vitest";
import { nameFromWhatsapp } from "../../../src/policy/whatsapp-name.ts";

describe("a name from WhatsApp", () => {
  it.each([
    ["Rahul Mehta", "Rahul Mehta"],
    ["  rahul   mehta ", "rahul mehta"],
    ["🔥 Rahul Mehta 🔥", "Rahul Mehta"],
    ["Rahul❤️Priya", "Rahul Priya"],
    ["👨‍👩‍👧 Mehta family", "Mehta family"],
    ["𝓡𝓪𝓱𝓾𝓵 𝐌𝐞𝐡𝐭𝐚", "Rahul Mehta"],
    ["~ Rahul ~", "Rahul"],
    ["Rahul (Delhi)", "Rahul Delhi"],
    ["Rahul - Gurgaon", "Rahul Gurgaon"],
    ["Rahul98", "Rahul"],
    ["Rahul 98100 12345", "Rahul"],
    ["A.Kumar", "A. Kumar"],
    ["Rahul...", "Rahul"],
    ["Rahul K.", "Rahul K"],
    ["Anne-Marie D'Souza", "Anne-Marie D'Souza"],
    ["राहुल मेहता 🙏", "राहुल मेहता"],
    ["लक्ष्मी", "लक्ष्मी"],
    ["राहुल Mehta", "राहुल Mehta"],
  ])("%s is kept as %s", (given, kept) => {
    expect(nameFromWhatsapp(given)).toBe(kept);
  });

  it.each([[null], [""], ["."], ["🙏"], ["+91 98100 12345"], ["1️⃣"], ["--"], ["​"]])(
    "is none where it holds no letter: %s",
    (given) => {
      expect(nameFromWhatsapp(given)).toBe("");
    },
  );

  it("never holds a link, whatever they put there", () => {
    const name = nameFromWhatsapp("https://example.com/win");
    expect(name).toBe("https example. com win");
    expect(isPersonName(name)).toBe(true);
  });

  it("keeps the whole words a form would take", () => {
    const given = Array.from({ length: 12 }, () => "Rahul").join(" ");
    const name = nameFromWhatsapp(given);
    expect(name.length).toBeLessThanOrEqual(MOST_NAME_LENGTH);
    expect(name.split(" ").every((word) => word === "Rahul")).toBe(true);
    expect(nameFromWhatsapp("a".repeat(90))).toBe("a".repeat(MOST_NAME_LENGTH));
  });
});
