// What a changed line must keep before the Words page saves it (src/policy/word-checks.ts).

import { describe, expect, it } from "vitest";
import { APPROVED_TEMPLATES, hindiButtons, SUBMITTED_TEMPLATES } from "../../../src/config/approved-templates.ts";
import { inParams } from "../../../src/domain/messages/wording-edits.ts";
import { addsAddress, isWrittenIn, longestOf, wordRefusal } from "../../../src/policy/word-checks.ts";

describe("a changed line of the site", () => {
  it("keeps every hole the page fills, and no other", () => {
    expect(wordRefusal("Fitted at home in {city}.", "A hair patch, fitted in {city}.", "site")).toBeNull();
    expect(wordRefusal("Fitted at home.", "A hair patch, fitted in {city}.", "site")).toBe("holes");
    expect(wordRefusal("Fitted in {city} by {name}.", "Fitted in {city}.", "site")).toBe("holes");
  });

  it("types no price and no reward, which the price book and the console set", () => {
    expect(wordRefusal("From Rs. 30,000.", "From {firstFit}.", "site")).toBe("holes");
    expect(wordRefusal("{firstFit}, or Rs. 2,000 off.", "{firstFit}.", "site")).toBe("price");
    for (const price of ["Rs 2,000", "rs. 2,000", "INR 2,000", "2,000 rupees", "2000 Rs", "2000/-"])
      expect([price, wordRefusal(`Now ${price} off.`, "Now less.", "site")]).toEqual([price, "price"]);
    for (const price of ["Rs  500", "₹  500", "Re. 1", "Re 1", "रु.  ५००", "500  rupees"])
      expect([price, wordRefusal(`Now ${price} off.`, "Now less.", "site", 60)]).toEqual([price, "price"]);
    for (const price of [
      "Rs: 500",
      "Rs.: 500",
      "Rs – 500",
      "*Rs* 500",
      "Rs\u200B500",
      "रु: 500",
      "500-rupees",
      "Rupees 500",
    ])
      expect([price, wordRefusal(`Now ${price} off.`, "Now less.", "site", 60)]).toEqual([price, "price"]);
    for (const fine of [
      "Re: 21 September, your visit.",
      "When you're 5 minutes away.",
      "We’re 2 streets off.",
      "It takes 10 rooms.",
      "Five hundred rupees.",
    ])
      expect([fine, wordRefusal(fine, "Now less.", "site", 60)]).toEqual([fine, null]);
    expect(wordRefusal("Within 2 hours 30.", "In 2 hours or so.", "site")).toBeNull();
    expect(wordRefusal("You get 3 service visits.", "Visits that land when you are fitted.", "site")).toBe("visits");
  });

  it("keeps a price the code's own wording gives, as the comparison's prices elsewhere", () => {
    expect(wordRefusal("Rs. 1,50,000 and up", "Rs. 1,00,000 to Rs. 3,00,000", "site")).toBeNull();
  });

  it("calls it a hair patch, in English and in Hindi, unless the wording before said otherwise", () => {
    for (const said of ["Your hair system.", "Hair-Systems", "a hair\u200B system", "आपका हेयर सिस्टम", "हेयरसिस्टम"])
      expect([said, wordRefusal(said, "Your hair patch.", "site", 60)]).toEqual([said, "hair_system"]);
    for (const said of ["हेअर सिस्टम", "हैयर सिस्टिम", "hair सिस्टम", "हेयर system", "HAIR\u00A0SYSTEM"])
      expect([said, wordRefusal(said, "Your hair patch.", "site", 60)]).toEqual([said, "hair_system"]);
    for (const said of [
      "hair–system",
      "hair_system",
      "*hair* system",
      "hair.system",
      "ha\u200Dir system",
      "hair’system",
    ])
      expect([said, wordRefusal(said, "Your hair patch.", "site", 60)]).toEqual([said, "hair_system"]);
    for (const fine of ["A chair system.", "Your hair. Systems are up.", "हेयर पैच, हमारा सिस्टम"])
      expect([fine, wordRefusal(fine, "Your hair patch.", "site", 60)]).toEqual([fine, null]);
    expect(wordRefusal("A hair patch, by our system.", "Your hair patch.", "site", 60)).toBeNull();
    expect(wordRefusal("Our hair systems.", "A hair system.", "site", 60)).toBeNull();
  });

  it("holds no placeholder text, is not empty, and keeps to a length the layout holds", () => {
    expect(wordRefusal("Placeholder copy", "Book a consultation", "site")).toBe("placeholder");
    expect(wordRefusal("   ", "Book a consultation", "site")).toBe("empty");
    const wording = "Book a consultation";
    expect(wordRefusal("x".repeat(longestOf(wording) + 1), wording, "site")).toBe("length");
    expect(longestOf(wording)).toBe(39);
  });
});

describe("a changed WhatsApp message", () => {
  const BOOKED = "Hi {{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}.";

  it("may be reworded, its details kept", () => {
    expect(wordRefusal("Hi {{1}}, all set.\nYour {{2}}: {{3}}, {{4}}, with {{5}}.", BOOKED, "message")).toBeNull();
  });

  it("names no hair system, fitting or visit in its first line, which the lock screen shows", () => {
    const fitted = "Hi {{1}}, your fitting is booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}.";
    expect(wordRefusal(fitted, BOOKED, "message")).toBe("first_line");
    const moved = "Hi {{1}}, your {{2}} is booked.\nIt is {{3}}, {{4}}, with {{5}}.";
    expect(wordRefusal(moved, BOOKED, "message")).toBe("first_line");
  });

  it("is told of its first line before what it calls a hair patch, which could not stand there either", () => {
    const ready = "Hi {{1}}, your hair system is ready.\nYour {{2}} is {{3}}, {{4}}, with {{5}}.";
    expect(wordRefusal(ready, BOOKED, "message")).toBe("first_line");
    const later = "Hi {{1}}, all set.\nYour hair system {{2}} is {{3}}, {{4}}, with {{5}}.";
    expect(wordRefusal(later, BOOKED, "message", 200)).toBe("hair_system");
  });

  it("names a sum by its detail, after a number of something else too", () => {
    const due = "Hi {{1}}, a payment is due.\nPay {{2}} rupees by {{3}}.";
    for (const fine of ["Pay by 5 – Rs. {{2}}, {{3}}.", "By 5 - INR {{2}}, {{3}}.", "5 बजे तक – रु {{2}}, {{3}} को।"])
      expect([fine, wordRefusal(`Hi {{1}}.\n${fine}`, due, "message", 200)]).toEqual([fine, null]);
    expect(wordRefusal("Hi {{1}}.\nPay 500 Rs, {{2}} by {{3}}.", due, "message", 200)).toBe("price");
  });

  it("does not start on a detail, as WhatsApp asks, unless the wording before does", () => {
    const said = "{{1}}, you're booked.\nYour {{2}} is {{3}}, {{4}}, with {{5}}.";
    for (const hidden of ["", "\u200B", "\u2060", "\uFEFF ", "\u00AD"])
      expect([hidden, wordRefusal(hidden + said, BOOKED, "message")]).toEqual([hidden, "starts_on_detail"]);
    expect(wordRefusal(said.replace("you're", "you are"), said, "message")).toBeNull();
  });

  it("does not end on a detail, as WhatsApp asks, unless the code's wording does", () => {
    const said = "Hi {{1}}, you're booked.\nWith {{5}}, {{3}}, {{4}}: your {{2}}";
    expect(wordRefusal(said, BOOKED, "message")).toBe("ends_on_detail");
    expect(wordRefusal(`${said}\u200B`, BOOKED, "message")).toBe("ends_on_detail");
    const link = "Hi {{1}}, your new look is ready.\nSee it: {{2}}";
    expect(wordRefusal("Hi {{1}}, it's ready.\nHave a look: {{2}}", link, "message")).toBeNull();
  });
});

describe("an address, a UPI ID or a phone number typed into a message", () => {
  it.each([
    "Pay maneman@okaxis.",
    "Pay maneman @ybl.",
    "Pay maneman\uFF20okaxis.",
    "Pay 9810000001@ybl.",
    "Call 98100–00001.",
    "Call 98100\u201100001.",
    "Call 98100_00001.",
    "Call 98100\u200B00001.",
    "See maneman\u200B.in",
    "See maneman .in",
    "Call 98100/00001.",
  ])("is found, however it is spaced: %s", (said) => {
    expect(addsAddress(said, "Hello.")).toBe(true);
  });

  it.each([
    "We're here 24x7, 10–11 a.m. and 2–4 p.m.",
    "See you @ 10:30 on 24-09-2026.",
    "Your visit is on Thu 24 Sep, 12–4 pm.",
    "Your visit is on 24/09/2026, any time.",
    "Reach us any day ... we are here.",
  ])("is not seen in a time or a date: %s", (said) => {
    expect(addsAddress(said, "Hello.")).toBe(false);
  });
});

it("lets the labels a first Hindi text begins with through, whatever the message", () => {
  for (const { name, buttons } of APPROVED_TEMPLATES) {
    const labels = hindiButtons(buttons).flatMap((button) => ("label" in button ? [button.label] : []));
    expect([name, labels.filter((label) => !isWrittenIn(label, "hi"))]).toEqual([name, []]);
  }
});

it("lets every message's text through as it stands, and as if its words were new", () => {
  const texts = [...APPROVED_TEMPLATES, ...SUBMITTED_TEMPLATES.en, ...SUBMITTED_TEMPLATES.hi]
    .filter(({ category }) => category !== "authentication")
    .map((form) => ({ name: form.name, language: form.language, text: inParams(form) }));
  expect(texts.length).toBeGreaterThan(80);
  for (const { name, language, text } of texts) {
    // Its details in their places and none of its words, so nothing it says is let off as said before.
    const shape = text.replace(/[^\n{}0-9]/g, "x");
    const asNew = wordRefusal(text, shape, "message", 2000);
    expect([name, wordRefusal(text, text, "message", 2000), asNew === "first_line" ? null : asNew]).toEqual([
      name,
      null,
      null,
    ]);
    expect([name, addsAddress(text, ""), isWrittenIn(text, language)]).toEqual([name, false, true]);
  }
});
