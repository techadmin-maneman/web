// What a library file's text is cleaned to and counted by (src/policy/library.ts), and what is a price in our own item
// (src/policy/price-figures.ts). The chance is seeded, and every price is made up.

import { describe, expect, it } from "vitest";
import { encodingOf, evenedText, pagesOf, TEXT_AT_MOST, textRefusal } from "../../../src/policy/library.ts";
import { holdsPrice } from "../../../src/policy/price-figures.ts";

describe("a file's text", () => {
  it("is cleaned to what is kept, so cleaning it again changes nothing", () => {
    const bits = [
      ...["a", " ", "\t", "\n", "\r", "\r\n", "e", "\u0301", "न", "\u093c"],
      ...["\u00a0", "\u0001", "\u2028", "\ufeff", "\u200b", "\u000c", "\u0085", "\u3000"],
    ];
    let state = 7;
    const chance = (below: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return Math.floor((state / 2 ** 32) * below);
    };
    for (let run = 0; run < 20_000; run += 1) {
      const raw = Array.from({ length: 1 + chance(9) }, () => bits[chance(bits.length)]).join("");
      const once = evenedText(raw);
      expect(evenedText(once), JSON.stringify(raw)).toBe(once);
    }
  });

  it("keeps two words apart where a page or a line ends between them", () => {
    expect(evenedText("ends\u000cPage\u000btwo\u0085three")).toBe("ends\nPage\ntwo\nthree");
  });

  it("is cleaned in a moment, however long a run of spaces it has", () => {
    const text = `a${" ".repeat(2_000_000)}b`;
    const before = performance.now();
    expect(evenedText(text)).toHaveLength(text.length);
    // Seconds at 40,000 spaces where each is looked at from every one before it.
    expect(performance.now() - before).toBeLessThan(2_000);
  });

  it("is counted by its letters, one that takes two places in the browser included", () => {
    const wide = "𝐀".repeat(TEXT_AT_MOST);
    expect(textRefusal(wide)).toBeNull();
    expect(pagesOf(wide)).toBe(15);
    expect(textRefusal(`${wide}a`)).toBe("too_long");
  });

  it("is no text where its bytes are a program's or a picture's", () => {
    expect(encodingOf(new Uint8Array([0x1f, 0x8b, 0x08, 0xff]))).toBeNull();
    expect(encodingOf(new Uint8Array([0x44, 0x6f, 0x6e, 0x92, 0x74]))).toBe("windows-1252");
  });
});

describe("a price", () => {
  it.each([
    ...["₹1,100", "Rs 1,100", "Rs. 1100", "Rs: 1,100", "INR 1100", "1,100/-", "1,100 rupees", "Rupees 1,100"],
    ...["1.1 lakh rupees", "Rs 2 crores", "11 thousand rupees", "11K rupees", "eleven thousand rupees", "₹11K"],
    ...["11 हज़ार रुपये", "११ हजार रु", "ग्यारह हज़ार रुपए", "2 लाख रुपये", "11 सौ रुपये", "11 hazaar rupees", "११k ₹"],
    ...["₹ १,१००", "रु 1100", "1100 रुपये", "Rs.\u202f1,100", "₹\u20091,100"],
  ])("is found as %j", (price) => {
    expect(holdsPrice(`Yours for ${price}.`)).toBe(true);
  });

  it.each([
    ...["A 4K photo.", "Pincodes in Delhi: 110017, 110021.", "In 2026 only.", "Lasts 6-8 months."],
    ...["A head has about 1 lakh hairs.", "We fit 10,000 only in the first year."],
    ...["सिर पर लगभग 1 लाख बाल होते हैं।", "हज़ारों लोग आए।"],
  ])("is not read into %j", (line) => {
    expect(holdsPrice(line)).toBe(false);
  });
});
