// Growth · Words in the console (apps/ops/src/words/; docs/decisions/0126-the-words-page.md): the lines, a line's
// wording changed where it reads in its record, and a line put back to the code's wording from its history, read in its
// box before it is kept. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Word } from "../../apps/ops/src/api.ts";
import { EDITING, review } from "../../apps/ops/src/content/common.ts";
import { words as copy } from "../../apps/ops/src/content/words.ts";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { WordsScreen } from "../../apps/ops/src/words/WordsScreen.tsx";
import { placeOf } from "../../apps/ops/src/words/WordForm.tsx";
import { WORD_LINES } from "../../src/domain/words/catalogue.ts";
import { answered } from "./render-hook.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan, pressBeside } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";

drawMessages();

const REPLY: Word = {
  key: "message:care_after_hours_v1",
  surface: "message",
  group: "Messages",
  where: "care_after_hours_v1",
  text: "Thank you for your message.\nWe're back at {{1}} and will reply by {{2}}.",
  reviewed: true,
  now: "Thank you for your message.\nWe're back at {{1}} and will reply by {{2}}.",
  changed: null,
  longest: 108,
  on_site: null,
};
const HERO: Word = {
  key: "site:home/hero.title",
  surface: "site",
  group: "Home",
  where: "hero",
  text: "A hair patch, fitted at home.",
  reviewed: false,
  now: "Hair, fitted at home.",
  changed: { by: "growth@maneman.test", at: "2026-10-05T06:30:00.000Z" },
  longest: 50,
  on_site: false,
};

let page: HTMLDivElement;
let root: Root;
let answers: Map<string, (init?: RequestInit) => Response>;
let sent: unknown[];

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-10-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  // The drawers open beside the page, as modal dialogs (../../packages/ui/Drawer.tsx).
  openDialogsAsJsdomCan();
  answers = new Map([
    ["GET /api/words", () => Response.json({ words: [REPLY, HERO], published: null })],
    ["GET /api/words/history", () => Response.json({ versions: [] })],
  ]);
  sent = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://ops.maneman.test").pathname;
      if (typeof init?.body === "string") sent.push(JSON.parse(init.body));
      const reply = answers.get(`${init?.method ?? "GET"} ${path}`);
      const refused = () => Response.json({ error: { code: "unavailable", request_id: "request-1" } }, { status: 503 });
      return Promise.resolve((reply ?? refused)(init));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const settle = () => answered();

/** The page in a head with room for its actions, as the frame draws it: Publish the site is the page's own. */
async function show() {
  const actions = document.createElement("div");
  document.body.append(actions);
  const head = {
    setSub: () => undefined,
    setOver: () => undefined,
    setRecord: () => undefined,
    setHeading: () => undefined,
    setRecordHead: () => undefined,
    actions,
    aside: null,
  };
  act(() => {
    root.render(createElement(PageHead.Provider, { value: head }, createElement(WordsScreen)));
  });
  await settle();
}

const button = (label: string) =>
  [...document.body.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === label || each.textContent.trim() === label,
  );

async function press(label: string) {
  await act(async () => {
    button(label)?.click();
    await answered();
  });
}

function type(text: string) {
  const box = document.body.querySelector("textarea");
  if (box === null) throw new Error("no wording box");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the Words page", () => {
  it("lists each line with the wording in force, and who changed it", async () => {
    await show();
    expect(document.body.textContent).toContain("Hair, fitted at home.");
    expect(document.body.textContent).toContain(copy.changed("growth@maneman.test", "Mon 5 Oct"));
    expect(document.body.textContent).toContain("Care after hours");
    expect(document.body.textContent).not.toContain("care_after_hours_v1");
  });

  // Half the client's copy was written in code and never read in a copy review, with nothing to say which.
  it("marks a line whose wording in the code no copy review has read", async () => {
    await show();
    const rows = [...document.body.querySelectorAll("tbody tr")].map((row) => row.textContent);
    expect(rows.find((row) => row.includes("Hair, fitted at home."))).toContain(copy.review.notReviewed);
    expect(rows.find((row) => row.includes("Care after hours"))).not.toContain(copy.review.notReviewed);
    // Find words lists those lines alone.
    const find = document.body.querySelector<HTMLInputElement>(
      `input[aria-label="${copy.narrow}"], input[type="search"]`,
    );
    if (find === null) throw new Error("no Find words box");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(find, copy.review.notReviewed);
      find.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    const found = [...document.body.querySelectorAll("tbody tr")].map((row) => row.textContent);
    expect(found.some((row) => row.includes("Hair, fitted at home."))).toBe(true);
    expect(found.some((row) => row.includes("Care after hours"))).toBe(false);
  });

  it("saves a line's wording where it reads", async () => {
    const reworded = "Thank you for writing.\nWe're back at {{1}} and will reply by {{2}}.";
    answers.set("POST /api/words", () =>
      Response.json({
        word: { ...REPLY, now: reworded, changed: { by: "growth@maneman.test", at: "2026-10-11T06:30:00.000Z" } },
      }),
    );
    await show();
    await press(copy.open("Care after hours"));
    expect(document.body.textContent).toContain(copy.form.code);
    expect(document.body.textContent).toContain(copy.form.atOnce);
    await press(`${EDITING.change} ${copy.form.wording}`);
    type(reworded);
    expect(sent).toEqual([]);
    await press(EDITING.save);
    expect(sent).toEqual([{ key: REPLY.key, text: reworded }]);
    expect(document.body.querySelector('[role="status"]:not(:empty)')?.textContent).toContain(EDITING.saved);
  });

  it("says why the words were refused", async () => {
    answers.set("POST /api/words", () =>
      Response.json({ error: { code: "invalid_request", fields: ["text.holes"], request_id: "r-1" } }, { status: 400 }),
    );
    await show();
    await press(copy.open("Care after hours"));
    await press(`${EDITING.change} ${copy.form.wording}`);
    type("Thank you for writing.");
    await press(EDITING.save);
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBe(copy.errors.holes);
    // Said on the box it names, which is marked as refused and described by it.
    const box = document.body.querySelector("textarea");
    expect(box?.getAttribute("aria-invalid")).toBe("true");
    const described = (box?.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id));
    expect(described.map((each) => each?.textContent)).toContain(copy.errors.holes);
  });

  it("puts a line back to the code’s wording from its history", async () => {
    answers.set("GET /api/words/history", () =>
      Response.json({
        versions: [
          {
            id: "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e",
            text: HERO.now,
            set_by: "growth@maneman.test",
            set_at: "2026-10-05T06:30:00.000Z",
          },
        ],
      }),
    );
    answers.set("POST /api/words", () =>
      Response.json({ word: { ...HERO, now: HERO.text, changed: null, on_site: false } }),
    );
    await show();
    await press(copy.open("Top of the page, title"));
    expect(document.body.textContent).toContain(copy.versions.by("growth@maneman.test", "Mon 5 Oct"));
    await press(copy.form.toCode);
    expect(document.body.querySelector("textarea")?.value).toBe(HERO.text);
    // Used and not saved yet, so a press beside the drawer does not lose it.
    pressBeside();
    expect(document.body.querySelector("textarea")?.value).toBe(HERO.text);
    expect(sent).toEqual([]);
    await press(EDITING.save);
    expect(sent).toEqual([{ key: HERO.key, text: null }]);
  });

  it("says that a change waits, and when the site was last published, after an earlier publish", async () => {
    const published = { at: "2026-10-04T06:30:00.000Z", by: "growth@maneman.test", lines: 2 };
    answers.set("GET /api/words", () => Response.json({ words: [REPLY, HERO], published }));
    await show();
    expect(document.body.textContent).toContain(
      `${copy.publish.waiting(1)} ${copy.publish.last("Sun 4 Oct", "growth@maneman.test")}`,
    );
  });

  it("publishes the site’s changed words once confirmed", async () => {
    answers.set("POST /api/words/publish", () =>
      Response.json({ published: { at: "2026-10-11T06:30:00.000Z", by: "growth@maneman.test", lines: 1 } }),
    );
    await show();
    // What waits, said once: never published, the change waiting says it all.
    expect(document.body.textContent).toContain(copy.publish.waiting(1));
    expect(document.body.textContent).not.toContain(copy.publish.never);
    expect(document.body.textContent).toContain(copy.notOnSite);
    await press(copy.publish.openCount(1));
    expect(document.body.textContent).toContain(copy.publish.changed(1));
    await press(review.send);
    expect(document.body.querySelector('[role="status"]:not(:empty)')?.textContent).toBe(copy.publish.done);
  });
});

// Two lines of one page with one name were two rows and two buttons alike: a label and the text beside it.
it("names each line of a page by a place of its own", () => {
  const places = WORD_LINES.map((line) => `${line.group}: ${placeOf({ ...line, now: line.text } as unknown as Word)}`);
  expect(places.filter((place, at) => places.indexOf(place) !== at)).toEqual([]);
});
