// Callers kept from a real call, drawn by chance and the same for each seed (src/policy/kept-callers.ts): each is held
// against what was put in it. Everyone and everything in it is made up.

import { expect, it } from "vitest";
import { callerAsKept, callerRefusal, LONGEST_CALLER, type CallerRefusal } from "../../../src/policy/kept-callers.ts";

/** A name or a place as it is told in English letters, and then in Hindi's. */
type Told = readonly [readonly string[], readonly string[]];
const PEOPLE: readonly Told[] = [
  [["Rohan"], ["रोहन"]],
  [["Bedi"], ["बेदी"]],
  [["Karan"], ["करण", "करन"]],
  [["Bhatia"], ["भाटिया"]],
  [["Mukherjee"], ["मुखर्जी"]],
  [["Iyer"], ["अय्यर"]],
  [["Vijay"], ["विजय"]],
  [["George"], ["जॉर्ज"]],
  [["Diya"], ["दिया"]],
  [["Rao"], ["राव"]],
  [["Goel"], ["गोयल"]],
  [["Bose"], ["बोस"]],
  [["Dutta"], ["दत्ता", "दत्त"]],
  [["Choudhary"], ["चौधरी"]],
  [["Grover"], ["ग्रोवर"]],
  [["Tandon"], ["टंडन", "टण्डन"]],
  [["Jha"], ["झा"]],
  [["Naidu"], ["नायडू"]],
  [["Pillai"], ["पिल्लई"]],
  [["Rathore"], ["राठौर"]],
];
const PLACES: readonly Told[] = [
  [
    ["Gurugram", "Gurgaon"],
    ["गुरुग्राम", "गुड़गांव"],
  ],
  [["Saket"], ["साकेत"]],
  [["Sector 45"], ["सेक्टर 45"]],
  [["Palm Court"], ["पाम कोर्ट"]],
  [["Mumbai"], ["मुंबई"]],
];
const JOINED = [
  ["", "ji", "bhai", " ji", "'s"],
  ["", "जी", "भाई", " साहब"],
] as const;
/** Nought to nine as they are said, a line for each way of saying them. */
const SAID = [
  "zero one two three four five six seven eight nine",
  "shunya ek do teen char paanch chhe saat aath nau",
  "शून्य एक दो तीन चार पाँच छह सात आठ नौ",
  "ज़ीरो वन टू थ्री फोर फाइव सिक्स सेवन एट नाइन",
].map((line) => line.split(" "));
/** Two figures said as one word. */
const PAIRS = [
  ["atthanve", "ikkis", "pachas", "barah", "unnis", "chalis"],
  ["अट्ठानवे", "इक्कीस", "पचास", "बारह", "उन्नीस", "चालीस"],
  ["eleven", "twelve", "nineteen", "seventeen", "fifteen", "thirteen"],
] as const;
const BETWEEN = ["", " ", "-", ".", ",", ":", "/", "_", " \u2013 "] as const;
const EVERYDAY = [
  "you want to ask at home first",
  "you have two patches and one is new",
  "ask if thirty five is too late",
  "say do din baad, teen baje",
  "say pachas hazaar, not one hundred more",
  "आप कल शाम को बात करना चाहते हैं",
  "बाल कम हैं, मदद चाहिए",
] as const;

/** What a part may have in it that is refused, in the order it is looked for. */
const REFUSED = ["number", "person", "place"] as const;
type Put = (typeof REFUSED)[number] | null;

it.each(Array.from({ length: 24 }, (_, nth) => nth + 1))(
  "refuses a card for what was put in it and for nothing else, by chance: seed %i",
  (seed) => {
    let at = seed;
    /** A number below `most`, the same for the same seed. */
    const pick = (most: number): number => {
      at = (at * 48_271) % 2_147_483_647;
      return at % most;
    };
    const one = <T>(from: readonly T[]): T => {
      const drawn = from[pick(from.length)];
      if (drawn === undefined) throw new Error("nothing to draw from");
      return drawn;
    };
    const times = <T>(many: number, draw: () => T): T[] => Array.from({ length: many }, draw);
    const inHindi = (figures: string) =>
      figures.replaceAll(/\d/g, (figure) => String.fromCodePoint(0x09_66 + Number(figure)));

    /** Six to ten figures: written with anything between them, or said one by one, by twos, or with a double. */
    const number = (): string => {
      const long = 6 + pick(5);
      const how = pick(4);
      if (how === 0) {
        const written = times(long, () => String(pick(10)))
          .join("")
          .replaceAll(/\d{2}(?=\d)/g, `$&${one(BETWEEN)}`);
        return pick(2) === 0 ? written : inHindi(written);
      }
      const words = one(SAID);
      if (how === 1) return times(long, () => one(words)).join(" ");
      if (how === 2) return times(Math.ceil(long / 2), () => one(one(PAIRS))).join(" ");
      return [...times(long - 2, () => one(words)), one(["double", "डबल"]), one(words)].join(" ");
    };
    /** A time or a round amount, which anybody may say. */
    const allowed = (): string => {
      const time = () => `${String(1 + pick(12))}:${String(pick(6))}${String(pick(10))}`;
      const money = () => `${String(1 + pick(20))},${String(pick(10))}${String(pick(10))},${String(pick(10))}00`;
      const said = times(1 + pick(3), pick(2) === 0 ? time : money).join(one([", ", " - ", "/"]));
      return pick(3) === 0 ? inHindi(said) : said;
    };

    for (let card = 0; card < 60; card += 1) {
      const [mine, notMine] = [new Set(times(2, () => one(PEOPLE))), new Set(times(2, () => one(PLACES)))];
      const others = PEOPLE.filter((each) => !mine.has(each));
      const elsewhere = PLACES.filter((each) => !notMine.has(each));
      const person = {
        name: [...mine].map((each) => one(one(each))).join(" "),
        places: [...notMine].map((each) => one(one(each))),
      };
      const named = (who: Told): string => {
        const script = pick(2);
        return `${one(who[script === 0 ? 0 : 1])}${one(JOINED[script === 0 ? 0 : 1])}`;
      };
      const words = (put: Put): string => {
        if (put === "number") return `say ${number()} to them`;
        if (put === "person") return `ask for ${named(one([...mine]))} again`;
        if (put === "place") return `you live in ${one(one(one([...notMine])))} now`;
        const free = pick(4);
        if (free === 0) return `ask for ${allowed()} if free`;
        if (free === 1) return `ask for ${named(one(others))} again`;
        if (free === 2) return `you live in ${one(one(one(elsewhere)))} now`;
        return one(EVERYDAY);
      };
      const draw = (most: number, between: string) => {
        const puts = times(1 + pick(most), (): Put => (pick(6) === 0 ? one(REFUSED) : null));
        return { text: puts.map(words).join(between), why: REFUSED.find((why) => puts.includes(why)) };
      };
      const drawn = { name: draw(1, ""), part: draw(5, one([" and ", ".\r\n\r\n"])), goes_well: draw(2, " and ") };
      const caller = callerAsKept({
        ...{ name: drawn.name.text, part: drawn.part.text, goes_well: drawn.goes_well.text },
      });

      let expected: CallerRefusal | null = null;
      for (const where of ["goes_well", "part", "name"] as const) {
        const why = caller[where].length > LONGEST_CALLER[where] ? "length" : drawn[where].why;
        if (why !== undefined) expected = { at: where, why };
      }
      expect(callerRefusal(caller, person), JSON.stringify({ caller, person })).toEqual(expected);
    }
  },
);
