// A kind of call (src/policy/call-kinds.ts), what ops may write of one (src/policy/call-kind-words.ts) and how its calls
// are scored (src/policy/call-scores.ts). Every word is made up.

import { describe, expect, it } from "vitest";
import {
  answersLost,
  CallKindShape,
  changesBetween,
  DETAILS,
  managingKindsOf,
  missingFrom,
  newKind,
  type Find,
} from "../../../src/policy/call-kinds.ts";
import {
  findsWithKeys,
  kindNameRefusal,
  kindRefusal,
  linesWithKeys,
  LONGEST,
  MOST,
  refusedField,
} from "../../../src/policy/call-kind-words.ts";
import { isLow, scoreOf, type LineAnswer } from "../../../src/policy/call-scores.ts";

const HI = "नमस्ते {{1}}, क्या अभी बात हो सकती है?";
const HOLDS: Find = {
  key: "holds",
  name: "What holds them back",
  type: "one_of",
  options: ["Looks", "Time", "Nothing"],
};
const WANTS: Find = { key: "wants", name: "Wants a demo", type: "yes_no" };
const kind = (changes: Partial<CallKindShape> = {}): CallKindShape => ({
  ...newKind("growth"),
  opening_en: "Hello {{1}}, is now a good time?",
  opening_hi: HI,
  brief: "Find out what they want, then offer a day.",
  finds: [WANTS, HOLDS],
  voice: "asha",
  ...changes,
});

const refused = (given: Parameters<typeof kindRefusal>[0]): string | null => {
  const why = kindRefusal(given);
  return why === null ? null : refusedField(why);
};

describe("a kind of call", () => {
  it("just added has what every kind begins with, and lacks its words and a voice", () => {
    expect(CallKindShape.parse(newKind("care"))).toEqual(newKind("care"));
    expect(missingFrom(newKind("care"))).toEqual(["brief", "opening_en", "opening_hi"]);
    expect(newKind("care")).toMatchObject({ voice: "sia", model: "model_1" });
  });

  it("is ready once it has a brief, both opening lines, a line in its scorecard, a model and a voice", () => {
    expect(missingFrom(kind())).toEqual([]);
    expect(missingFrom(kind({ opening_hi: " " }))).toEqual(["opening_hi"]);
    expect(missingFrom(kind({ scorecard: [], model: null }))).toEqual(["scorecard", "model"]);
  });

  it("may be told no skin or allergies, and no card or bank detail", () => {
    expect(DETAILS.filter((detail) => /skin|allerg|card|bank|upi|iban/.test(detail))).toEqual([]);
    for (const detail of ["skin_and_allergies", "card", "bank_account"]) {
      expect(CallKindShape.safeParse({ ...kind(), told: [detail] }).success).toBe(false);
    }
  });

  it("is its team's to change: Growth's by managing Growth, Care's by managing clients and care", () => {
    expect(managingKindsOf("growth")).toEqual({ area: "growth", level: "manage" });
    expect(managingKindsOf("care")).toEqual({ area: "clients_care", level: "manage" });
  });
});

describe("what a version changed", () => {
  it("is nothing where the two are the same", () => {
    expect(changesBetween(kind(), kind())).toEqual([]);
  });

  it("is named a part at a time, and an answer or a line at a time", () => {
    const now = kind({
      opening_en: "Hi {{1}}, a word?",
      finds: [
        { ...WANTS, name: "Would like a demo" },
        { key: "time", name: "Time they want", type: "time" },
      ],
      scorecard: [],
      told: ["first_name"],
      voice: "meera",
    });
    expect(changesBetween(kind(), now)).toEqual([
      { part: "opening_en" },
      { part: "finds", key: "wants", name: "Would like a demo", how: "changed" },
      { part: "finds", key: "time", name: "Time they want", how: "added" },
      { part: "finds", key: "holds", name: "What holds them back", how: "removed" },
      { part: "scorecard", key: "facts_right", name: "Were its facts right?", how: "removed" },
      { part: "told" },
      { part: "voice" },
    ]);
  });

  it("loses an answer taken out, one of another type and a choice taken out, but none by a new name", () => {
    const lost = (finds: Find[]) => answersLost(kind(), kind({ finds }));
    expect(lost([{ ...WANTS, name: "Would like a demo" }, HOLDS])).toEqual([]);
    expect(lost([HOLDS])).toEqual([{ key: "wants", choices: null }]);
    expect(lost([{ ...WANTS, type: "words" }, HOLDS])).toEqual([{ key: "wants", choices: null }]);
    expect(lost([WANTS, { ...HOLDS, options: ["Looks", "Nothing", "Family"] }])).toEqual([
      { key: "holds", choices: ["Time"] },
    ]);
  });
});

describe("what ops may write of a kind", () => {
  it("is taken a part at a time, and the Hindi may be emptied", () => {
    expect(refused({ brief: "Find out what they want.\n\nAsk one thing at a time." })).toBeNull();
    expect(refused({ opening_en: "Hello {{1}}." })).toBeNull();
    expect(refused({ opening_hi: "" })).toBeNull();
    expect(refused(kind())).toBeNull();
  });

  it.each([
    [{ brief: " " }, "brief.empty"],
    [{ brief: "Say it is Rs. 500 for a small one." }, "brief.price"],
    [{ brief: "Never say {name} aloud." }, "brief.holes"],
    [{ brief: "Send them to example.com." }, "brief.link"],
    [{ brief: "a".repeat(LONGEST.brief + 1) }, "brief.length"],
    [{ opening_en: "नमस्ते, कैसे हैं?" }, "opening_en.language"],
    [{ opening_en: "a ".repeat(LONGEST.opening) }, "opening_en.length"],
    [{ opening_hi: "Hello, is this a good time?" }, "opening_hi.language"],
    [{ never: [] }, "never.empty"],
    [{ never: ["Said a price", "said a price "] }, "never.twice"],
    [{ finds: [WANTS, { ...HOLDS, name: "wants a demo" }] }, "finds.1.name.twice"],
    [{ finds: [{ ...HOLDS, options: ["Looks", "looks"] }] }, "finds.0.choices.twice"],
    [{ finds: [{ ...WANTS, name: "Wants\na demo" }] }, "finds.0.name.line_break"],
    [{ finds: Array.from({ length: MOST + 1 }, () => WANTS) }, "finds.too_many"],
    [{ scorecard: [{ key: "a", question: "Kind?", yes_when: " " }] }, "scorecard.0.yes_when.empty"],
    [
      {
        scorecard: [
          { key: "a", question: "Kind?", yes_when: "It was" },
          { key: "b", question: "kind?", yes_when: "It was" },
        ],
      },
      "scorecard.1.question.twice",
    ],
  ] satisfies [Parameters<typeof kindRefusal>[0], string][])("refuses %j as %s", (given, field) => {
    expect(refused(given)).toBe(field);
  });

  it("holds names that read alike to be one, of a kind and of an answer", () => {
    const find = (key: string, name: string) => ({ key, name, type: "words" as const });
    for (const alike of ["Best  time", "Best\u200B time", " BEST TIME "]) {
      expect(kindNameRefusal(alike, ["Best time"])).toBe("twice");
      expect(kindRefusal({ finds: [find("a", "Best time"), find("b", alike)] })).toMatchObject({
        each: 1,
        why: "twice",
      });
    }
  });

  it("gives no two kinds one name, however it is typed", () => {
    expect(kindNameRefusal("Winter offer", ["Service due"])).toBeNull();
    expect(kindNameRefusal(" service DUE", ["Service due"])).toBe("twice");
    expect(kindNameRefusal("  ", [])).toBe("empty");
  });
});

describe("the keys of a kind's answers", () => {
  it("stay as an answer is renamed or changes type", () => {
    const renamed: Find = { ...WANTS, name: "Would like a demo" };
    expect(findsWithKeys([renamed], [WANTS])).toEqual([renamed]);
  });

  it("are new for a new answer, and never one an answer taken out had", () => {
    const again = { key: null, name: "Wants", type: "words" } as const;
    expect(findsWithKeys([again], [WANTS])).toEqual([{ ...again, key: "wants_2" }]);
    expect(findsWithKeys([{ ...again, name: "क्या चाहिए" }], [])).toEqual([
      { ...again, name: "क्या चाहिए", key: "answer" },
    ]);
  });

  it("come back with an answer of the same name and type as one taken out", () => {
    expect(findsWithKeys([{ key: null, name: "wants a demo", type: "yes_no" }], [WANTS])?.[0]?.key).toBe("wants");
    expect(findsWithKeys([WANTS, { key: null, name: "wants a demo", type: "yes_no" }], [WANTS])?.[1]?.key).toBe(
      "wants_a_demo",
    );
  });

  it("are refused where the kind never had one, or has it twice", () => {
    expect(findsWithKeys([{ ...WANTS, key: "made_up" }], [WANTS])).toBeNull();
    expect(findsWithKeys([WANTS, WANTS], [WANTS])).toBeNull();
  });

  it("are given to the lines of a scorecard the same way", () => {
    const line = { key: null, question: "Did it listen?", yes_when: "It let them finish" };
    expect(linesWithKeys([line], [])).toEqual([{ ...line, key: "did_it_listen" }]);
  });
});

describe("a call's score", () => {
  it.each([
    [["yes", "partly", "yes", "no", "not_known"], 63],
    [["yes", "yes"], 100],
    [["no"], 0],
    [["partly", "not_known"], 50],
  ] satisfies [LineAnswer[], number][])("of %j is %i", (answers, score) => {
    expect(scoreOf(answers, false)).toBe(score);
  });

  it("is 0 where it broke a rule, however well it did, and even where nothing else is known", () => {
    expect(scoreOf(["yes", "yes"], true)).toBe(0);
    expect(scoreOf(["not_known"], true)).toBe(0);
  });

  it("is none where every line is not known, which is not low", () => {
    expect(scoreOf(["not_known", "not_known"], false)).toBeNull();
    expect(isLow(null, 70)).toBe(false);
  });

  it("is rounded half up, as the sum is done by hand", () => {
    // 23 of 40 is 57.5.
    const lines: LineAnswer[] = [...Array<LineAnswer>(11).fill("yes"), "partly", ...Array<LineAnswer>(8).fill("no")];
    expect(scoreOf(lines, false)).toBe(58);
  });

  it("is low below its kind's own number, and not at it", () => {
    expect(isLow(69, 70)).toBe(true);
    expect(isLow(70, 70)).toBe(false);
    expect(isLow(70, 80)).toBe(true);
  });
});
