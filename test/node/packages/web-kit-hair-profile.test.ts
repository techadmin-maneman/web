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
  it("sends a grey left blank as none", () => {
    const form = fitFormOf(null);
    expect(form.figures).toEqual({ base_width_in: "", base_length_in: "", grey_percent: "" });
    expect(fitOf(form)).toMatchObject({ base_width_in: null, base_length_in: null, grey_percent: 0 });
    const typed = (grey_percent: string) => fitOf({ ...form, figures: { ...form.figures, grey_percent } });
    expect([typed(" "), typed("20"), typed("0")].map((fit) => fit?.grey_percent)).toEqual([0, 20, 0]);
  });

  // Typed before the 0 it opened with, a 5 read 50 and was sent.
  it("reads a blank grey as 0, and takes what is typed in place of a 0", () => {
    expect(["", "0", "20", "twenty"].map((held) => greyBox(held, () => undefined).value)).toEqual([
      "0",
      "0",
      "20",
      "twenty",
    ]);

    const typedIn = (held: string, box: string, data: string | null) => {
      const heard: string[] = [];
      greyBox(held, (text) => heard.push(text)).onChange({ currentTarget: { value: box }, nativeEvent: { data } });
      return heard;
    };
    expect([typedIn("", "50", "5"), typedIn("", "05", "5"), typedIn("0", "50", "5")]).toEqual([["5"], ["5"], ["5"]]);
    // Only a 0 gives way: a 0 typed after a 5 is 50.
    expect([typedIn("5", "50", "0"), typedIn("20", "205", "5")]).toEqual([["50"], ["205"]]);
    // Cleared, or 0 typed, it is held as the answer it is, not as a box nobody has typed in.
    expect([typedIn("2", "", null), typedIn("", "", null), typedIn("", "00", "0")]).toEqual([["0"], ["0"], ["0"]]);
  });

  // A 3 typed where the 2 of a 20 was deleted read 3.
  it("keeps the 0 a delete leaves of a longer grey for what is typed beside it, until the box is left", () => {
    const box = { value: "" };
    let held = "20";
    const press = (value: string, data: string | null) => {
      box.value = value;
      greyBox(held, (text) => {
        held = text;
      }).onChange({ currentTarget: box, nativeEvent: { data } });
      return held;
    };
    expect([press("0", null), press("30", "3")]).toEqual(["0", "30"]);
    expect([press("0", null), press("", null), press("50", "5")]).toEqual(["0", "0", "5"]);

    held = "20";
    press("0", null);
    greyBox(held, () => undefined).onBlur({ currentTarget: box });
    expect(press("50", "5")).toBe("5");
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
      figures: { ...begun.figures, grey_percent: "0" },
    });
    expect(fitFilledIn(begun, null)).toEqual(begun);

    // A grey nobody typed takes the one recorded; a 0 typed over a 20 stays, though a newer version says 20 still.
    const recorded = fitOf({ ...form, figures: { ...form.figures, grey_percent: "20" } });
    const filled = (grey_percent: string) =>
      fitFilledIn({ ...form, figures: { ...form.figures, grey_percent } }, recorded).figures.grey_percent;
    expect(["", "0", "30"].map(filled)).toEqual(["20", "0", "30"]);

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
