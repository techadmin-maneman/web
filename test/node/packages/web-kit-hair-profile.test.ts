// The hair profile form the technician's step and the console's correction share (packages/web-kit/hair-profile.ts),
// held to the API's rules (src/policy/hair-profile.ts; docs/decisions/0106-a-clients-hair-profile.md): a figure the
// form lets through is one the API takes.

import { describe, expect, it } from "vitest";
import {
  bodyOf,
  choicesWith,
  COLOURS,
  figureOf,
  fitFilledIn,
  greyBox,
  fitFormOf,
  fitOf,
  historyFilledIn,
  historyOf,
  MEASUREMENTS,
  refusedFigures,
  toggleRemedy,
  type FitForm,
} from "../../../packages/web-kit/hair-profile.ts";

const WIDTH = MEASUREMENTS.base_width_in;

describe("the profile form", () => {
  it("takes a figure in the ranges the API takes, to one decimal", () => {
    expect(figureOf("8.5", WIDTH)).toBe(8.5);
    expect(figureOf(" 8 ", WIDTH)).toBe(8);
    expect(figureOf("", WIDTH)).toBeNull();
    // Centimetres typed for inches are out of range.
    for (const typed of ["8.25", "20.3", "8e0", "-8", "eight"]) expect(figureOf(typed, WIDTH)).toBe("invalid");
  });

  it("sends the fit spec only once every figure is one the API takes", () => {
    const form = fitFormOf(null);
    const typed = (figures: Partial<FitForm["figures"]>): FitForm => ({
      ...form,
      figures: { ...form.figures, ...figures },
    });
    expect(fitOf(typed({ base_width_in: "8", grey_percent: "20" }))).toMatchObject({
      base_width_in: 8,
      grey_percent: 20,
    });
    expect(fitOf(typed({ grey_percent: "20.5" }))).toBeNull();
    expect(fitOf(typed({ base_width_in: "80" }))).toBeNull();
  });

  // A profile with no grey would match no stock code (docs/decisions/0106-a-clients-hair-profile.md).
  it("starts the grey at none, and sends one left blank as none", () => {
    const form = fitFormOf(null);
    expect(form.figures).toEqual({ base_width_in: "", base_length_in: "", grey_percent: "0" });
    expect(fitOf(form)).toMatchObject({ base_width_in: null, base_length_in: null, grey_percent: 0 });
    const typed = (grey_percent: string) => fitOf({ ...form, figures: { ...form.figures, grey_percent } });
    expect([typed(""), typed(" "), typed("20"), typed("0")].map((fit) => fit?.grey_percent)).toEqual([0, 0, 20, 0]);
  });

  // Typed before the 0 it opened with, a 5 read 50 and was sent.
  it("takes what is typed in place of the grey's 0, and leaves the box a figure", () => {
    const typedIn = (value: string, held: string, data: string | null) => {
      let grey = value;
      greyBox(value, (next) => {
        grey = next;
      }).onChange({ currentTarget: { value: held }, nativeEvent: { data } });
      return grey;
    };
    expect([typedIn("0", "50", "5"), typedIn("0", "05", "5"), typedIn("0", "", null)]).toEqual(["5", "5", ""]);
    // Only the 0 gives way: a 0 typed after a 5 is 50.
    expect([typedIn("5", "50", "0"), typedIn("20", "205", "5")]).toEqual(["50", "205"]);

    const left = (value: string) => {
      let grey = value;
      greyBox(value, (next) => {
        grey = next;
      }).onBlur();
      return grey;
    };
    expect(["", " ", "0", "020", "20", "200", "twenty"].map(left)).toEqual([
      "0",
      "0",
      "0",
      "20",
      "20",
      "200",
      "twenty",
    ]);
  });

  // The chips ran #1 … #8, #1B, as an object's integer-like keys come first.
  it("offers the colours in the suppliers' order, #1B after #1", () => {
    expect(COLOURS.slice(0, 3)).toEqual(["1", "1B", "2"]);
  });

  // The client's answers, read once the technician had begun.
  it("fills in what is blank from a profile, and nothing else", () => {
    const form = fitFormOf(null);
    const begun = {
      choices: { ...form.choices, colour: "2" as const },
      figures: { ...form.figures, base_width_in: "8" },
    };
    const read = fitOf({ ...form, choices: { ...form.choices, norwood_stage: "V", colour: "1B" } });
    expect(fitFilledIn(begun, read)).toEqual({
      choices: { ...form.choices, norwood_stage: "V", colour: "2" },
      figures: begun.figures,
    });
    expect(fitFilledIn(begun, null)).toEqual(begun);

    // The grey's opening 0 is nobody's answer: one recorded since takes its place, and one typed stays.
    const recorded = fitOf({ ...form, figures: { ...form.figures, grey_percent: "30" } });
    const filled = (grey_percent: string) =>
      fitFilledIn({ ...form, figures: { ...form.figures, grey_percent } }, recorded).figures.grey_percent;
    expect(["0", "", "20"].map(filled)).toEqual(["30", "30", "20"]);

    const answered = { remedies: ["none" as const], transplant_year: null, skin_and_allergies: "Dry" };
    const blank = { remedies: [], year: "", skin: "" };
    expect(historyFilledIn(blank, answered)).toEqual({ remedies: ["none"], year: "", skin: "Dry" });
    expect(historyFilledIn({ ...blank, remedies: ["minoxidil"] }, answered)).toEqual({
      remedies: ["minoxidil"],
      year: "",
      skin: "Dry",
    });
    expect(historyFilledIn(blank, null)).toEqual(blank);
  });

  it("takes none of the remedies alone", () => {
    expect(toggleRemedy(["minoxidil"], "none")).toEqual(["none"]);
    expect(toggleRemedy(["none"], "finasteride")).toEqual(["finasteride"]);
    expect(toggleRemedy(["minoxidil", "finasteride"], "minoxidil")).toEqual(["finasteride"]);
  });

  it("keeps a transplant's year only beside a transplant, and never one to come", () => {
    expect(historyOf({ remedies: ["transplant"], year: "2019", skin: " " }, 2026)).toEqual({
      remedies: ["transplant"],
      transplant_year: 2019,
      skin_and_allergies: null,
    });
    expect(historyOf({ remedies: ["minoxidil"], year: "2019", skin: "" }, 2026)?.transplant_year).toBeNull();
    expect(historyOf({ remedies: ["transplant"], year: "2027", skin: "" }, 2026)).toBeNull();
  });

  it("sends the history with the fit spec, none where nothing of it was said, and the version it started from", () => {
    const fit = fitOf(fitFormOf(null));
    if (fit === null) throw new Error("an empty form is a fit spec");
    const history = { remedies: ["minoxidil" as const], transplant_year: null, skin_and_allergies: "Dry" };
    const from = "d0000000-0000-4000-8000-000000000001";
    expect(bodyOf(fit, history, from)).toEqual({ fit, history, based_on: from });
    expect(bodyOf(fit, { remedies: [], transplant_year: null, skin_and_allergies: null }, null)).toEqual({
      fit,
      history: null,
      based_on: null,
    });
  });
});

describe("the console's correction, on the same form", () => {
  // The console checked only that a figure was a number, and left its range to the API.
  it("names each figure typed that the API would refuse", () => {
    const { figures } = fitFormOf(null);
    expect(refusedFigures({ ...figures, base_width_in: "abc", grey_percent: "50", base_length_in: "90" })).toEqual([
      "base_width_in",
      "base_length_in",
    ]);
  });

  it("takes a choice from a list's control only as one of the list, and an empty one as none", () => {
    const { choices } = fitFormOf(null);
    expect(choicesWith(choices, "density_percent", "120").density_percent).toBe(120);
    expect(choicesWith(choices, "colour", "1B").colour).toBe("1B");
    expect(choicesWith(choices, "attachment", "staples").attachment).toBeNull();
    expect(choicesWith(choices, "product", "").product).toBeNull();
    expect(choicesWith(choices, "product", "natural").product).toBe("natural");
  });
});
