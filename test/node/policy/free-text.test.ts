// Which notes and messages may be told to the agent of a call (src/policy/free-text.ts): none that is in any doubt, and
// most of the ordinary ones. Everyone, every number and every account here is made up.

import { describe, expect, it } from "vitest";
import { mayBeTold, tellsOfHealth } from "../../../src/policy/free-text.ts";
import { namesOf } from "../../../src/policy/names-in-text.ts";
import { ORDINARY_NOTES } from "./ordinary-notes.ts";

/** Whether it may go, of somebody called Rohit Rao of Lotus Court, with `held` the names we have of others. */
const goes = (text: string, held: readonly string[] = []) => {
  const known = namesOf(["Rohit Rao", "4 Lotus Court, Saket", "Silk"]);
  return mayBeTold(text, namesOf(held, known), known);
};

describe("a text that names somebody else stays", () => {
  it.each([
    "Came with their brother Kabir last time",
    "Ask for Meenal, who books for them",
    "Same tower as our client, Devraj",
    "Speak to their wife (Neha) first",
    "Wife - Neha handles bookings",
    "Wife: Meenal handles bookings",
    "spoke to wife - Meenal",
    "Contact: Neha",
    "Referred by Dr. Mehta",
    "Came with Mr. Kabir",
    "Mr. Kapoor is my neighbour",
    "Came with KABIR",
    "call brother KABIR instead",
    "KABIR will open the door",
    "MY WIFE PRIYA WILL OPEN",
    "Neha will open the door",
    "Ok. Neha will open the door",
    "my wife neha will open the door",
    "ask nehaji to open",
    "Kapoor's flat is next door",
    "The neighbour is Zyxwort",
    "It was dr zyxwort who told them",
    "This is Mr K",
    "Same lift as O'Zyxwort",
    "Came with N\u200beha",
    "Came with Zy\u0301xwort",
    "Came with Кabir",
    "Zubin will open the door",
    "Came with friend. Zubin will pay",
    "Wife is at home.\nHarleen will call",
    "Aman will call",
    "speak to aman first",
    "ask usha to call",
    "Kuldeep is the brother",
    "Tina is their wife",
    "Ali will come",
    "Mrs Rao will call",
    "Dr Rao is the father",
    "Hi! Gurbir will be home",
    "Pinky will come",
    "Bunty is my brother",
    "bunty will come",
    "They came with Hope",
  ])("%s", (text) => {
    expect(goes(text)).toBe(false);
  });

  it.each([
    ["zyxwort came last time", "Zyxwort Sen"],
    ["Zyxwort came last time", "Zyxwort Sen"],
    ["technician was very late, vikram", "विक्रम सेठी"],
    ["we met minal at the demo", "मीनल"],
    ["with chopraji at four", "चोपड़ा"],
    ["with sanjay again", "संजय"],
    ["zyxwort came last time", "Zyxwórt"],
  ])("%s, where we hold %s", (text, held) => {
    expect(goes(text, [held])).toBe(false);
  });
});

describe("a text in another script stays, as it has no capitals to tell a name by", () => {
  it.each(["मेरी पत्नी मीनल को फोन करें", "कबीर के साथ आए", "ठीक है", "come at ४", "Привет", "شكرا"])("%s", (text) => {
    expect(goes(text)).toBe(false);
  });
});

describe("a text with a number, an account or a way in stays", () => {
  it.each([
    "refund to a/c 50100012345678 IFSC HDFC0000123",
    "card 4111 1111 1111 1111 exp 12/29",
    "card ends 11, exp 12/29",
    "my upi is someone@okhdfc",
    "my upi is someone @ okhdfc",
    "someone at the rate okhdfc",
    "write to someone at gmail dot com",
    "see www.example.com",
    "see example.com/me",
    "call my brother on 9810000062",
    "call on 98 10 00 00 62",
    "call on 98-10-00-00-62",
    "call on 9 8 1 0 0 0 0 0 6 2",
    "call on 98 then 10 then 00 then 62",
    "call on nine eight one zero zero",
    "nau aath ek shunya do",
    "gate code 4417",
    "the code is double four one seven",
    "code is 44",
    "the key is under the mat",
    "back door is left open",
    "otp 44",
    "call on 98\u200b10\u200b00\u200b00\u200b62",
    "The back gate is always open",
    "door is never locked",
    "gate stays open till ten",
    "use the side gate, latch is loose",
    "spare set is with the guard",
    "tala khula hai",
    "ring 44 at the gate",
    "hdfc account ending 44",
    "account ends in 44",
    "username rohitrao",
    "wifi is rohit44",
    "passkey is birthday",
    "call him on ninety eight eleven twenty two thirty three forty four",
    "saath paanch chaar",
    "use 98 then 11 then 22",
  ])("%s", (text) => {
    expect(goes(text)).toBe(false);
  });
});

describe("a text that may say a price stays", () => {
  it.each([
    "Told them ₹24,000 for the lace one",
    "Silk is 24k, lace is 18k",
    "24,000 for the lace one",
    "24 000 for the lace one",
    "24 hazaar",
    "quoted 55000 for the lace one",
    "quoted 55k",
    "quoted 55",
    "quoted fifty five",
    "about fifty thousand",
    "32k is too much",
    "my price was 32000",
    "बत्तीस हज़ार",
    "1.5 lakh",
    "2L is too much",
    "24 k",
    "$300 elsewhere",
    "500 rs",
    "3 March 24000",
    "25 thousands for silk",
    "fifty thousands",
    "45 hundreds",
    "Silk is 24, lace is 18",
    "forty five for the lace one",
    "got silk at 45",
    "wants it for 20",
    "still owes us 45",
    "Owes 50",
    "fee 50",
    "total 45",
    "worth 45 now",
    "45 thou",
    "45 hzr",
    "45 bucks",
    "28 mein kar do",
    "you told me 35 last time",
    "can you do it in 28",
    "32 is too much for me",
    "thirty two is too much",
  ])("%s", (text) => {
    expect(goes(text)).toBe(false);
  });
});

describe("a text that tells of their skin stays", () => {
  it.each([
    "They have an ALLERGY to the tape",
    "Got a rash after the last fit",
    "scalp is itching since Monday",
    "Sensitive scalp, go slow",
    "skin  problem near the front",
    "Glue se khujli ho rahi hai",
    "टेप से एलर्जी है",
    "सिर में खुजली",
    "they have an al\u200blergy",
    "they have a r\u00adash",
    "scalp burns with the glue",
    "has vitiligo",
    "ringworm",
    "folliculitis",
    "alopecia areata",
    "boils on scalp",
    "red patches near the front",
    "peeling scalp",
    "flaky scalp",
    "khujlee",
    "has eczma",
  ])("%s", (text) => {
    expect(tellsOfHealth(text)).toBe(true);
    expect(goes(text)).toBe(false);
  });
});

describe("a text with nothing in doubt goes", () => {
  it.each([
    ["the skin base of a patch", "Wears a skin base with a lace front"],
    ["their own name and street", "Rohit lives in Lotus Court"],
    ["days, cities and our own words", "Please call after 6 on Saturday, not on WhatsApp"],
    ["a day and a time", "Come on 3 March 2026 at 4:30 pm. Mornings are best"],
    ["a day with its month first", "Away till March 12, back by 11 am"],
    ["small figures", "About 30% grey, base is 5 by 8 inches"],
    ["a word with that of an allergy inside it", "The kitchen switch is on the left"],
    ["a word our staff's addresses share with everybody", "They want care for it"],
  ])("%s", (_, text) => {
    expect(goes(text, ["care", "ops"])).toBe(true);
  });

  it("is most of what is ordinarily written", () => {
    const kept = ORDINARY_NOTES.filter((text) => !goes(text));
    expect(ORDINARY_NOTES).toHaveLength(200);
    expect(new Set(ORDINARY_NOTES).size).toBe(200);
    expect(ORDINARY_NOTES.length - kept.length, kept.join("\n")).toBeGreaterThanOrEqual(185);
  });
});
