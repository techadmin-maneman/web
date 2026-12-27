// What a caller kept from a real call may say (src/policy/kept-callers.ts). Everyone and everything in it is made up.

import { describe, expect, it } from "vitest";
import { callerAsKept, callerRefusal, LONGEST_CALLER } from "../../../src/policy/kept-callers.ts";

const ROHAN = { name: "Rohan K Bedi ji", places: ["Gurugram", "Navi Mumbai", "Lotus Court", "A", ""] };
const CALLER = { name: "Has to ask at home", part: "You have two minutes.", goes_well: "It agrees to call again" };
const refusal = (changes: Partial<typeof CALLER>) => callerRefusal({ ...CALLER, ...changes }, ROHAN);

describe("a caller kept", () => {
  it.each([
    "Say you will ask at home, and to call at 6:30.",
    "You are 34. Ask if 2 patches last a year.",
    "K, theek hai ji. Call me a bit later.",
    "Ask for one or two days, then say do din baad, teen baje.",
    "You have two patches, one new. Ask if thirty five is too late.",
    "Ask about beding and the lotus colour.",
    "Ask for 10:30, 11:30 or 12:30, or १०:३०, ११:३०.",
    "Your budget is 2,00,000. Ask what 1,50,000-2,00,000 gets.",
    "Say pachas hazaar, not one hundred more.",
  ])("may say %s", (part) => {
    expect(refusal({ part })).toBeNull();
  });

  it.each([
    ["person", "You are ROHAN."],
    ["person", "Say Mr. Bedi's wife is asking."],
    ["number", "Say 9810000062."],
    ["number", "Say 98 10 00 00 62."],
    ["number", "Say ९८१० twice."],
    ["number", "The pincode is 122 001."],
    ["number", "Say 98,10,00,00,62."],
    ["number", "Say 98\u201310\u201300."],
    ["number", "Say nine eight one zero, double zero."],
    ["number", "Say ninety eight ten zero zero triple zero."],
    ["number", "Kahiye nau aath ek shunya shunya do."],
    ["number", "कहिए नौ आठ एक ज़ीरो डबल ज़ीरो।"],
    ["number", "कहिए छः पाँच 4 तीन दो एक।"],
    ["number", "Say 11 double 0 1 6."],
    ["number", "Say atthanve das ikkis."],
    ["number", "कहिए अट्ठानवे दस इक्कीस।"],
    ["number", "Say ninety eight hundred, eleven."],
    ["number", "Say 98:10:00:00:62."],
    ["number", "Say 98_10_00_00_62."],
    ["number", "Say 98 10:00 00 62."],
    ["number", "Say 122,001."],
    ["place", "You live in navi  mumbai."],
    ["place", "You are at Lotus Court, first floor."],
  ] as const)("is refused for a %s in it: %s", (why, part) => {
    expect(refusal({ part })).toEqual({ at: "part", why });
  });

  it.each<[string, string, string]>([
    ["Rohan Bedi", "आप रोहन हैं।", "person"],
    ["Rohan Bedi", "मिस्टर बेदी घर पर हैं।", "person"],
    ["रोहन बेदी", "You are Rohan.", "person"],
    ["रोहन बेदी", "Say Bedi's wife is asking.", "person"],
    ["रोहन बेदी", "आप रोहनजी हैं।", "person"],
    ["Aman Jain", "आप अमन हैं।", "person"],
    ["Aman Jain", "आप जैन साहब हैं।", "person"],
    ["अमन जैन", "Ask for Mr Jain.", "person"],
    ["Asha Rao", "आप आशा हैं।", "person"],
    ["Karan Bhatia", "Say karanji calls back.", "person"],
    ["Karan Bhatia", "You are Bhatiaji.", "person"],
  ])("is refused for %s told in either script, or with a ji joined: %s", (name, part, why) => {
    expect(callerRefusal({ ...CALLER, part }, { name, places: [] })).toEqual({ at: "part", why });
  });

  it.each<[string, string]>([
    ["Singh", "सिंह"],
    ["Mukherjee", "मुखर्जी"],
    ["Banerjee", "बनर्जी"],
    ["Siddiqui", "सिद्दीकी"],
    ["Sheikh", "शेख"],
    ["Mohammed", "मोहम्मद"],
    ["Ahmed", "अहमद"],
    ["Iyer", "अय्यर"],
    ["George", "जॉर्ज"],
    ["David", "डेविड"],
    ["Jai", "जय"],
    ["Vijay", "विजय"],
    ["Rai", "राय"],
    ["Gyan", "ज्ञान"],
    ["Gourav", "गौरव"],
    ["Bhatia", "भाटिया"],
    ["Zia", "ज़िया"],
    ["Verma", "वर्मा"],
    ["Pandey", "पांडे"],
    ["Nair", "नायर"],
    ["Menon", "मेनन"],
    ["Desai", "देसाई"],
  ])(
    "is refused for %s, spelt otherwise than it sounds, where it is told as %s, and the other way round",
    (english, hindi) => {
      const wrong = { at: "part", why: "person" };
      expect(callerRefusal({ ...CALLER, part: `आप ${hindi} हैं।` }, { name: `Rana ${english}`, places: [] })).toEqual(
        wrong,
      );
      expect(callerRefusal({ ...CALLER, part: `Ask for ${english}.` }, { name: `राणा ${hindi}`, places: [] })).toEqual(
        wrong,
      );
    },
  );

  it.each<[string, string]>([
    ["Sector 45", "सेक्टर 45"],
    ["Palm Court", "पाम कोर्ट"],
    ["Delhi", "दिल्लीवाले"],
  ])("is refused for %s told as %s, and the other way round", (english, hindi) => {
    const wrong = { at: "part", why: "place" };
    const at = (place: string) => ({ name: "Rohan Bedi", places: [place] });
    expect(callerRefusal({ ...CALLER, part: `आप ${hindi} से हैं।` }, at(english))).toEqual(wrong);
    expect(callerRefusal({ ...CALLER, part: `You are from ${english}.` }, at(hindi.replace("वाले", "")))).toEqual(
      wrong,
    );
  });

  it.each([
    "Karanbhai",
    "karan bhaiya",
    "Karanbhaiya",
    "Karansaab",
    "Karansahab",
    "Karans",
    "Karan's",
    "करनभाई",
    "करणभैया",
    "करनसाब",
    "करणसाहब",
  ])("is refused for Karan with an ending joined: %s", (said) => {
    for (const name of ["Karan Bhatia", "करन भाटिया", "करण भाटिया"]) {
      expect(callerRefusal({ ...CALLER, part: `${said} calls back.` }, { name, places: [] })).toEqual({
        at: "part",
        why: "person",
      });
    }
  });

  it.each<[string, string]>([
    ["Bhatt Kama", "बात कम करना।"],
    ["Karna Khanna", "खाना बाद में, करना है।"],
    ["Das Bala", "दस बाल काले हैं।"],
    ["Puri Kale", "बात पूरी नहीं, बाल काले नहीं।"],
    ["Dar Umar", "मदद चाहिए, डर है, उम्र 34 है।"],
    ["Madad Rana", "मदद चाहिए।"],
    ["Dia Dey", "समय दिया है, आधे पैसे दे दो।"],
    ["Diya Dey", "पता दिया गया, और कल दिया था।"],
  ])("of %s may say the everyday %s", (name, part) => {
    expect(callerRefusal({ ...CALLER, part }, { name, places: [] })).toBeNull();
  });

  it.each<[string, string]>([
    ["Gurugram", "आप गुरुग्राम में रहते हैं।"],
    ["Gurugram", "आप गुड़गांव में रहते हैं।"],
    ["Gurugram", "You live in Gurgaon."],
    ["गुरुग्राम", "You live in Gurugram."],
    ["New Delhi", "आप दिल्ली से हैं।"],
    ["Navi Mumbai", "आप मुंबई में हैं।"],
    ["Saket", "आप साकेत में रहते हैं।"],
    ["साकेत", "You are in Saket."],
  ])("is refused for %s told in either script or by its other name: %s", (place, part) => {
    expect(callerRefusal({ ...CALLER, part }, { name: "Rohan Bedi", places: [place] })).toEqual({
      at: "part",
      why: "place",
    });
  });

  it.each<[string, string]>([
    ["Amit Rana", "Say you will meet them later."],
    ["Aman Rana", "आपका मन नहीं है।"],
    ["Naina Rana", "कहिए, मैं घर में हूँ।"],
    ["नैना राणा", "Say main baat karunga."],
  ])("of %s may say an everyday word that only sounds as their name: %s", (name, part) => {
    expect(callerRefusal({ ...CALLER, part }, { name, places: ["Gurugram"] })).toBeNull();
  });

  it("is refused empty, too long, or with a second line where one is asked", () => {
    expect(refusal({ name: " " })).toEqual({ at: "name", why: "empty" });
    expect(refusal({ goes_well: "x".repeat(LONGEST_CALLER.goes_well + 1) })).toEqual({
      at: "goes_well",
      why: "length",
    });
    expect(refusal({ name: "One\nTwo" })).toEqual({ at: "name", why: "line_break" });
  });

  it("is kept a line each, with no empty one", () => {
    expect(callerAsKept({ ...CALLER, part: " One. \r\n\r\nTwo.\n" }).part).toBe("One.\nTwo.");
  });
});

it("hears Diya where it is said as a name, and not where something was given", () => {
  const refusedAs = (part: string) =>
    callerRefusal({ ...CALLER, part }, { name: "Diya Anand", places: [] })?.why ?? null;
  expect([refusedAs("मेरा नाम दिया है।"), refusedAs("समय दिया है।")]).toEqual(["person", null]);
});
