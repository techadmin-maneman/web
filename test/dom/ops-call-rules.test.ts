// Settings · Calls · Call rules (apps/ops/src/call-rules/): what each says while it is empty, and one changed, refused,
// set by somebody else first, or answered by nobody. Every number is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putBack, saveFresh } from "../../apps/ops/src/api.ts";
import { CallRules } from "../../apps/ops/src/call-rules/CallRules.tsx";
import type { Rules } from "../../apps/ops/src/call-rules/call-rules-api.ts";
import { callRules as copy } from "../../apps/ops/src/content/call-rules.ts";
import { UNCONFIRMED } from "../../apps/ops/src/content/common.ts";
import { oneUndo } from "../../packages/ui/one-undo.ts";
import { SAID } from "../../packages/ui/words.ts";
import { CALL_RULES } from "../../src/policy/call-rules.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

drawMessages(oneUndo(putBack, saveFresh));

const CARE = "+919810000081";
const LINE = "+919810000082";
const OTHER = "+919810000083";
const SET: Rules = {
  rules: { ...CALL_RULES, care_number: CARE, line_number: LINE },
  care_hours: { opens: 540, closes: 1260 },
  mine: true,
};

let page: HTMLDivElement;
let root: Root;
/** What the API holds, what it was sent, and what becomes of the next change. */
let held: Rules;
let sent: { rule: string; value: string; was: string | null }[];
let next: "kept" | "lost_but_kept" | "lost" | "our_number" | "superseded" | "not_permitted";

const refused = (code: string, status: number, fields?: string[]) =>
  Response.json({ error: { code, request_id: "r-1", ...(fields && { fields }) } }, { status });

function patched(url: string, body: string): Promise<Response> {
  const rule = url.split("/").at(-1) ?? "";
  const { value, was } = JSON.parse(body) as { value: string; was: string | null };
  sent.push({ rule, value, was });
  const now = next;
  next = "kept";
  if (now === "our_number") return Promise.resolve(refused("invalid_request", 400, ["value.our_number"]));
  if (now === "not_permitted") {
    held = { ...held, mine: false };
    return Promise.resolve(refused("not_permitted", 403));
  }
  if (now === "superseded") {
    held = { ...held, rules: { ...held.rules, [rule]: OTHER } };
    return Promise.resolve(refused("superseded", 409));
  }
  // As the API has it: nothing is set over what was not read.
  if (held.rules[rule as keyof Rules["rules"]] !== was) return Promise.resolve(refused("superseded", 409));
  if (now !== "lost") held = { ...held, rules: { ...held.rules, [rule]: value === "" ? null : value } };
  return now === "kept" ? Promise.resolve(Response.json(held)) : Promise.reject(new TypeError("the answer was lost"));
}

beforeEach(() => {
  openDialogsAsJsdomCan();
  [held, sent, next] = [SET, [], "kept"];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/whoami")) return Promise.reject(new TypeError("not asked here"));
      if (init?.method !== "PATCH") return Promise.resolve(Response.json(held));
      return patched(url, typeof init.body === "string" ? init.body : "{}");
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

async function open(rules: Partial<Rules["rules"]> = {}, mine = true) {
  held = { ...SET, rules: { ...SET.rules, ...rules }, mine };
  act(() => {
    root.render(createElement(CallRules));
  });
  await answered();
}
const changes = () => [...page.querySelectorAll<HTMLButtonElement>("button[aria-label^='Change ']")];
function press(button: HTMLButtonElement | null | undefined) {
  if (!button) throw new Error("no such button");
  act(() => {
    button.click();
  });
}
/** Opens a rule's box unless it is open, types in it and saves. */
async function give(name: string, typed: string) {
  const box = () =>
    document.querySelector<HTMLInputElement>("dialog input, dialog textarea, form input, form textarea");
  if (box() === null) press(changes().find((each) => each.getAttribute("aria-label") === `Change ${name}`));
  const found = box();
  if (found === null) throw new Error("no box");
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(found), "value")?.set?.call(found, typed);
    found.dispatchEvent(new Event("input", { bubbles: true }));
  });
  press(document.querySelector<HTMLButtonElement>("button[type=submit]"));
  await answered();
  await answered();
}

async function undo() {
  press([...document.querySelectorAll<HTMLButtonElement>("button")].find((each) => each.textContent === SAID.undo));
  await answered();
  await answered();
}

describe("the rules for the calls made to us", () => {
  it("read as they are set, Care's hours as they are set elsewhere", async () => {
    await open();
    expect(page.textContent).toContain("+91 98100 00081");
    expect(page.textContent).toContain("+91 98100 00082");
    expect(page.textContent.replaceAll("\u00a0", " ")).toContain("9:00 am to 9:00 pm");
    expect(page.querySelector("a")?.getAttribute("href")).toBe("/settings/care-hours");
    expect(page.textContent).toContain(CALL_RULES.away_en);
    expect(page.textContent).toContain(CALL_RULES.away_hi);
    expect(changes()).toHaveLength(4);
  });

  it.each([
    ["Care’s", { care_number: null }, [copy.without.care_number]],
    ["the assistant’s", { line_number: null }, [copy.without.line_number]],
    ["either", { care_number: null, line_number: null }, [copy.without.care_number, copy.without.line_number]],
    ["neither", {}, []],
  ])("say what does not work without %s number", async (_, rules, said) => {
    await open(rules);
    const all = Object.values(copy.without);
    expect(all.filter((words) => page.textContent.includes(words))).toEqual(said);
    expect(page.textContent.split(copy.notSet)).toHaveLength(said.length + 1);
  });

  it("have nothing to change for whoever may only look", async () => {
    await open({}, false);
    expect(page.textContent).toContain("+91 98100 00081");
    expect(changes()).toHaveLength(0);
  });

  it("are changed one at a time, over what was read, and a number emptied", async () => {
    await open();
    await give(copy.names.care_number, "98100 00083");
    expect(sent).toEqual([{ rule: "care_number", value: OTHER, was: CARE }]);
    expect(page.textContent).toContain("+91 98100 00083");
    await give(copy.names.line_number, "");
    expect(sent.at(-1)).toEqual({ rule: "line_number", value: "", was: LINE });
    expect(page.textContent).toContain(copy.without.line_number);
  });

  it.each([
    [copy.names.care_number, "98100", copy.why.number],
    [copy.names.away_en, "", copy.why.empty],
    [copy.names.away_en, "Care अभी नहीं है।", copy.why.language],
    [copy.names.away_hi, "Hi {{1}}", copy.why.says_name],
  ])("are not sent where %s cannot be %j", async (name, typed, words) => {
    await open();
    await give(name, typed);
    expect(document.body.textContent).toContain(words);
    expect(sent).toEqual([]);
  });

  it("say so where the number is one of ours, in the words of each", async () => {
    for (const key of ["care_number", "line_number"] as const) {
      await open({ [key]: null });
      next = "our_number";
      await give(copy.names[key], OTHER);
      expect(document.body.textContent).toContain(copy.ours[key]);
      act(() => {
        root.render(null);
      });
    }
  });

  it("show what somebody else set first, and go over it when saved again", async () => {
    await open();
    next = "superseded";
    await give(copy.names.care_number, "98100 00084");
    expect(document.body.textContent).toContain(copy.errors.superseded);
    expect(page.textContent).toContain("+91 98100 00083");
    await give(copy.names.care_number, "98100 00084");
    expect(sent.at(-1)).toEqual({ rule: "care_number", value: "+919810000084", was: OTHER });
    expect(held.rules.care_number).toBe("+919810000084");
  });

  it("are only to be looked at once the change is refused as somebody else's to make", async () => {
    await open();
    next = "not_permitted";
    await give(copy.names.care_number, "98100 00084");
    expect(page.textContent).toContain("+91 98100 00081");
    expect(changes()).toHaveLength(0);
    expect(document.body.textContent).toContain(copy.errors.not_permitted);
    expect(held.rules.care_number).toBe(CARE);
  });

  it("are looked at again where no answer came: kept, or not known to be", async () => {
    await open();
    next = "lost_but_kept";
    await give(copy.names.care_number, "98100 00083");
    expect(document.body.textContent).not.toContain(UNCONFIRMED);
    expect(page.textContent).toContain("+91 98100 00083");
    next = "lost";
    await give(copy.names.care_number, "98100 00084");
    expect(document.body.textContent).toContain(UNCONFIRMED);
    expect(page.textContent).toContain("+91 98100 00083");
  });

  it("are sent when typed back after an answer that was lost, as what was read need not be what is kept", async () => {
    await open();
    next = "lost";
    await give(copy.names.care_number, "98100 00083");
    held = { ...held, rules: { ...held.rules, care_number: OTHER } };
    await give(copy.names.care_number, "98100 00081");
    expect(sent).toHaveLength(2);
    expect(document.body.textContent).toContain(copy.errors.superseded);
    expect(page.textContent).toContain("+91 98100 00083");
  });

  describe("have an Undo", () => {
    it.each([
      ["a number", copy.names.care_number, {}, "98100 00083", { value: CARE, was: OTHER }],
      ["one that was empty", copy.names.care_number, { care_number: null }, "98100 00083", { value: "", was: OTHER }],
      ["one emptied", copy.names.line_number, {}, "", { value: LINE, was: null }],
      [
        "the words it comes with",
        copy.names.away_en,
        {},
        "Care will call you back.",
        { value: CALL_RULES.away_en, was: "Care will call you back." },
      ],
    ] as const)("that puts back %s, over what was just saved", async (_, name, rules, typed, back) => {
      await open(rules);
      const before = held;
      await give(name, typed);
      expect(held).not.toEqual(before);
      await undo();
      expect(sent).toHaveLength(2);
      expect(sent.at(-1)).toMatchObject(back);
      expect(held.rules).toEqual(before.rules);
      expect(page.textContent.includes(copy.notSet)).toBe(name === copy.names.care_number && back.value === "");
    });

    it.each([
      ["a number", "care_number", "98100 00084", OTHER],
      ["words", "away_en", "Care will call you back.", "Care are out until nine."],
    ] as const)("that puts back %s somebody else set first, once it was saved over", async (_, key, typed, theirs) => {
      await open();
      held = { ...held, rules: { ...held.rules, [key]: theirs } };
      await give(copy.names[key], typed);
      expect(document.body.textContent).toContain(copy.errors.superseded);
      await give(copy.names[key], typed);
      expect(held.rules[key]).not.toBe(theirs);
      await undo();
      expect(held.rules[key]).toBe(theirs);
    });

    it("that leaves what somebody else has set since, and says so", async () => {
      await open();
      await give(copy.names.care_number, "98100 00084");
      next = "superseded";
      await undo();
      expect(document.body.textContent).toContain(copy.errors.superseded);
      expect(page.textContent).toContain("+91 98100 00083");
    });
  });
});
