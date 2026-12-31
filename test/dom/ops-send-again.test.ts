// A reply of ours that did not go, sent again from the chat (apps/ops/src/care/SendAgain.tsx;
// docs/decisions/0130-replies-from-the-care-inbox.md): where it is offered, that the chat is read first, and the key it
// goes by. Every name, number and address is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Thread } from "../../apps/ops/src/care/Thread.tsx";
import { care as copy } from "../../apps/ops/src/content/care.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { ARJUN } from "./ops-messages-fixtures.ts";
import { answered } from "./render-hook.ts";

drawMessages();

const FAILED_AT = "2026-09-21T05:20:00.000Z";
const LATER = "2026-09-21T05:31:00.000Z";
const WORDS = "Yes, 6:00 pm works.";

const said = (kind: "in" | "out", at: string, text: string | null, over: object = {}) => ({
  ...{ kind, at, author: kind === "in" ? "client" : "care@maneman.test", text, delivery: null },
  ...{ delivered_at: null, read_at: null, refusal: null, photo: null },
  ...over,
});
const failed = said("out", FAILED_AT, WORDS, { delivery: "failed", refusal: { code: "131047" } });
const went = said("out", LATER, WORDS, { delivery: "sent" });
const threadOf = (...items: object[]) => ({
  ...{ conversation: ARJUN, items, close_reason: null, piece_report: null },
});

let page: HTMLDivElement;
let root: Root;
/** The chat as a read gives it, and what a reply answers; null for no answer at all. */
let chat: object;
let replied: () => Response | null;
let sent: { key: string | null; body: unknown }[];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-09-21T06:00:00Z"), toFake: ["Date"] });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  chat = threadOf(failed);
  replied = () => Response.json(threadOf(failed, went));
  sent = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url, "https://ops.maneman.test");
      if (init?.method === "POST" && pathname.endsWith("/replies")) {
        const body = typeof init.body === "string" ? (JSON.parse(init.body) as object) : null;
        sent.push({ key: new Headers(init.headers).get("Idempotency-Key"), body });
        const answer = replied();
        return answer === null ? Promise.reject(new TypeError("no answer")) : Promise.resolve(answer);
      }
      if (pathname === `/api/conversations/${ARJUN.id}`) return Promise.resolve(Response.json(chat));
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  vi.useRealTimers();
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

async function show(items: object) {
  chat = items;
  act(() => {
    root.render(createElement(Thread, { conversation: ARJUN }));
  });
  await answered();
}

const again = () =>
  [...document.body.querySelectorAll("button")].filter((each) => each.textContent.trim() === copy.thread.sendAgain);

async function press(button: HTMLButtonElement | undefined) {
  await act(async () => {
    button?.click();
    await answered();
  });
}

describe("a reply that did not go", () => {
  it("is sent again in its own words, by a key made from the reply, and the button goes", async () => {
    await show(threadOf(failed));
    again()[0]?.focus();
    await press(again()[0]);
    expect(sent).toEqual([{ key: `again-${ARJUN.id}-${FAILED_AT}`, body: { text: WORDS } }]);
    expect(again()).toHaveLength(0);
    expect(document.body.textContent).toContain(copy.compose.sent);
    // The keyboard goes on from the chat, not from the top of the page.
    expect(document.activeElement?.getAttribute("role")).toBe("group");
  });

  it.each([
    ["an older one, a newer having gone", [failed, went]],
    ["one that may have gone", [{ ...failed, delivery: "unconfirmed" }]],
    ["one that went", [went]],
    ["one whose words were erased", [{ ...failed, text: null }]],
    [
      "one with a photograph",
      [{ ...failed, photo: { id: "7a1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d", state: "lost", width: null, height: null } }],
    ],
  ])("is not offered on %s", async (_which, items) => {
    await show(threadOf(...items));
    expect(document.body.textContent).toContain("care@maneman.test");
    expect(again()).toHaveLength(0);
  });

  it("goes nowhere where a colleague's reply is the newest by now, and the chat shows it", async () => {
    await show(threadOf(failed));
    chat = threadOf(failed, went);
    await press(again()[0]);
    expect(sent).toEqual([]);
    expect(again()).toHaveLength(0);
  });

  it("shows the reply that went where a colleague sent it again first, and sends no other", async () => {
    await show(threadOf(failed));
    replied = () => {
      chat = threadOf(failed, went);
      return Response.json({ error: { code: "idempotency_key_reused", request_id: "r-3" } }, { status: 422 });
    };
    await press(again()[0]);
    expect(sent).toHaveLength(1);
    expect(again()).toHaveLength(0);
    expect(document.body.textContent).not.toContain(copy.errors.unconfirmed);
  });

  it("says it may have gone while a colleague's is on its way, and shows it once it is in", async () => {
    await show(threadOf(failed));
    replied = () => Response.json({ error: { code: "idempotency_key_reused", request_id: "r-3" } }, { status: 422 });
    await press(again()[0]);
    expect(document.body.textContent).toContain(copy.errors.unconfirmed);
    chat = threadOf(failed, went);
    await press(again()[0]);
    expect(sent).toHaveLength(1);
    expect(again()).toHaveLength(0);
  });

  it("goes by the same key where no answer came, and says it may have gone", async () => {
    await show(threadOf(failed));
    replied = () => null;
    await press(again()[0]);
    expect(document.body.textContent).toContain(copy.errors.unconfirmed);
    await press(again()[0]);
    expect(sent.map(({ key }) => key)).toEqual(Array(2).fill(`again-${ARJUN.id}-${FAILED_AT}`));
  });

  it("leaves the reply box a key of its own for the same words, once the chat shows a newer reply", async () => {
    await show(threadOf(failed));
    replied = () => null;
    await press(again()[0]);
    replied = () => Response.json(threadOf(failed, went));
    chat = threadOf(failed, went);
    await press(again()[0]);
    const box = document.body.querySelector("textarea");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, WORDS);
      box?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press(
      [...document.body.querySelectorAll("button")].find((each) => each.textContent.trim() === copy.compose.send),
    );
    expect(sent).toHaveLength(2);
    expect(sent[1]?.key).not.toContain("again-");
  });

  it("says why it was refused, in the reply box's words, and stays", async () => {
    await show(threadOf(failed));
    replied = () => Response.json({ error: { code: "window_closed", request_id: "r-2" } }, { status: 409 });
    await press(again()[0]);
    expect(document.body.textContent).toContain(copy.errors.window_closed);
    expect(again()).toHaveLength(1);
  });
});
