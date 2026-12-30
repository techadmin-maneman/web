// The search on Clients (apps/ops/src/clients/FindClientScreen.tsx): what stands in the list's place as it is asked,
// answered late or out of order, refused, shortened and cleared. Nothing it finds here is anyone: each answer says no
// one matches the words it was for.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FindClientScreen } from "../../apps/ops/src/clients/FindClientScreen.tsx";
import { clients } from "../../apps/ops/src/content.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { states } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const copy = clients.find;

let page: HTMLElement;
let root: Root;
/** Each search as it was asked, answered when the test says. */
let asked: { text: string; none: () => Promise<void>; fail: (code?: string, status?: number) => Promise<void> }[];

const acted = (what: () => void) =>
  act(async () => {
    what();
    await answered();
  });

function answer(url: string, init?: RequestInit): Response | Promise<Response> {
  const { pathname } = new URL(url, "https://ops.maneman.test");
  if (pathname !== "/api/clients/find")
    return Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 });
  return new Promise((resolve) => {
    asked.push({
      text: (JSON.parse(init?.body as string) as { text: string }).text,
      none: () =>
        acted(() => {
          resolve(Response.json({ clients: [], more: false }));
        }),
      fail: (code = "unavailable", status = 503) =>
        acted(() => {
          resolve(Response.json({ error: { code, request_id: "r-2" } }, { status }));
        }),
    });
  });
}

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  asked = [];
  window.history.replaceState(null, "", "/clients");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", contractChecked("ops", answer));
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  await acted(() => {
    root.render(createElement(FindClientScreen));
  });
});

afterEach(async () => {
  // A search left unanswered would be joined by the next test's of the same words.
  for (const each of asked) await each.none();
  act(() => {
    root.unmount();
  });
  forgetKept();
  page.remove();
  vi.unstubAllGlobals();
});

const box = (): HTMLInputElement => {
  const drawn = page.querySelector<HTMLInputElement>("form input");
  if (drawn === null) throw new Error("the search is not drawn");
  return drawn;
};
const type = (words: string) =>
  acted(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Until what was just asked, if anything, has gone out: well inside the pause in typing. */
const sent = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const enter = async () => {
  await acted(() => box().form?.requestSubmit());
  await sent();
};
/** Past the pause in typing that asks. */
const rest = () => act(() => new Promise((resolve) => setTimeout(resolve, 350)));
const plain = (words: string) => words.replaceAll("\u00a0", " ");
const says = (words: string) => plain(page.textContent).includes(plain(words));
/** The list is in its place: its views stand over it. */
const listed = () => page.querySelector('[role="radiogroup"]') !== null;
const again = () =>
  acted(() =>
    [...page.querySelectorAll("button")]
      .filter(({ textContent }) => textContent === states.retry)
      .at(-1)
      ?.click(),
  );
const texts = () => asked.map(({ text }) => text);

it("asks nothing and keeps the list for Enter on an empty box, or one of spaces", async () => {
  await enter();
  await type("  ");
  await enter();
  expect([texts(), listed(), says(copy.errors.invalid_request)]).toEqual([[], true, false]);
});

it("says too little is typed in the list's place, until the box is cleared", async () => {
  await type("s");
  await enter();
  expect([texts(), listed(), says(copy.errors.invalid_request)]).toEqual([[], false, true]);
  await type("");
  expect([listed(), says(copy.errors.invalid_request)]).toEqual([true, false]);
});

it("asks once for Enter inside the pause", async () => {
  await type("suri");
  await enter();
  await rest();
  expect(texts()).toEqual(["suri"]);
});

it("goes back to the list where a failed search is shortened, and asks the same words again typed again", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  expect(listed()).toBe(false);
  await type("s");
  expect(listed()).toBe(true);
  await type("suri");
  await rest();
  expect(texts()).toEqual(["suri", "suri"]);
});

it("keeps the list away while other words are asked after a failure", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  await type("anand");
  await rest();
  expect([texts(), listed()]).toEqual([["suri", "anand"], false]);
  await asked[1]?.none();
  expect(says(copy.none("anand"))).toBe(true);
});

it("asks once for the same words entered twice, and hears no earlier answer after later words", async () => {
  await type("suri");
  await enter();
  await enter();
  expect(texts()).toEqual(["suri"]);
  await type("anand");
  await enter();
  await asked[1]?.none();
  await asked[0]?.fail();
  expect([texts(), says(copy.none("anand"))]).toEqual([["suri", "anand"], true]);
});

it("drops an answer, or a failure, that comes once the box is cleared", async () => {
  await type("suri");
  await enter();
  await type("");
  await asked[0]?.none();
  expect([listed(), says(copy.none("suri"))]).toEqual([true, false]);
  await type("suri");
  await enter();
  await type("");
  await asked[1]?.fail();
  expect(listed()).toBe(true);
});

it("asks the words that failed again by Try again, and offers none where the search is not theirs to make", async () => {
  await type("suri");
  await enter();
  await asked[0]?.fail();
  await again();
  await sent();
  expect([texts(), listed()]).toEqual([["suri", "suri"], false]);
  await asked[1]?.fail("not_permitted", 403);
  expect([says(copy.errors.not_permitted), listed()]).toEqual([true, false]);
  await again();
  await sent();
  expect(texts()).toHaveLength(2);
});
