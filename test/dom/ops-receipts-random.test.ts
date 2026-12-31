// Receipts recorded by chance, the same for each seed (apps/ops/src/purchasing/useReceipt.ts): answered, lost before or
// after they were written, landing late, failed, their order read or not, left by Back, and others of the same things
// recorded meanwhile, by a colleague or on a second screen. Whatever comes, a press is one receipt, what is said of it is
// said of it alone, and none goes while another is in unsaid. Every order in it is made up.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderDrawer } from "../../apps/ops/src/purchasing/OrderDrawer.tsx";
import type { Order, Orders } from "../../apps/ops/src/purchasing/types.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { BOOK, ORDER } from "../../e2e/ops/purchasing-book.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS, LEAVING, states } from "../../packages/ui/words.ts";
import { receiptIdOf } from "../../src/lib/receipt-id.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const ME = "ops@maneman.in";
const SIGNED_IN = {
  ...{ signed_in_as: ME, sign_out: null, cities: [], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: [] },
};

let page: HTMLDivElement;
let root: Root;
let order: Order;
let areReadsLost: boolean;
/** What becomes of the next receipt sent. */
let fate: "done" | "lost" | "late" | "landed" | "failed";
/** The receipts sent from this page, in or not, each by the ID its press's key makes. */
let sentHere: Set<string>;
/** Those a person here has been told are in, by its own words or by an earlier receipt's. */
let heard: Set<string>;
/** Those still in doubt as another from here was heard of: found later, a person is to check what has arrived. */
let passed: Set<string>;
/** Presses still on their way as their answer was given up on. */
let onTheirWay: (() => void)[];
/** What else happens once a receipt is answered, and what does while it is still being recorded. */
let asAnswered: () => void;
let asRecorded: () => void;
/** What was sent while another press from here was in and not heard of. */
let unread: string[];
let said: string[];
/** How many times an earlier receipt was said to be in. */
let timesEarlier: number;
/** How many the last receipt pressed brings; null where none was since it was last asked. */
let pressed: number | null;
const isNonePressed = () => pressed === null;

/** What a receipt brings: how many of the one thing ordered, and its freight, which the order does not show. */
interface Brought {
  readonly lines: readonly { readonly received: number }[];
}
const bringing = (received: number): Brought => ({ lines: [{ received }] });

const receive = (by: string, { lines: [brought] }: Brought, id = `rc-${String(order.receipts.length + 1)}`) => {
  if (order.receipts.some((each) => each.id === id)) return;
  const line = { po_line_id: "pl-1", received: brought?.received ?? 0, damaged: 0, qc_failed: 0 };
  const receipt: Order["receipts"][number] = {
    ...{ id, received_by: by, received_at: "2026-09-21T06:30:00.000Z", supplier_invoice: null },
    ...{ books: "next_sync", books_refused: null },
    lines: [{ ...line, lot_code: null, expires_on: null, landed_unit_paise: 4500 }],
  };
  order = { ...order, state: "part_received", receipts: [...order.receipts, receipt] };
};
const inFromHere = () => order.receipts.map(({ id }) => id).filter((id) => sentHere.has(id));
const mine = () => inFromHere().length;
/** How many are in stock, whoever recorded them. */
const inStock = () => order.receipts.reduce((sum, { lines }) => sum + (lines[0]?.received ?? 0), 0);
const book = (): Orders => ({ ...BOOK, orders: [order] });
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

async function api(url: string, init: RequestInit): Promise<Response> {
  if (url.includes("whoami")) return Response.json(SIGNED_IN);
  if (init.method !== "POST") return areReadsLost ? lost() : Response.json(book());
  const answer = answerTo(init, await receiptIdOf(new Headers(init.headers).get("Idempotency-Key") ?? ""));
  asAnswered();
  return answer;
}

function answerTo(init: RequestInit, id: string): Response | Promise<Response> {
  const brought = JSON.parse(init.body as string) as Brought;
  pressed = brought.lines[0]?.received ?? 0;
  sentHere.add(id);
  if (inFromHere().some((each) => each !== id && !heard.has(each))) unread.push(id);
  asRecorded();
  if (fate === "late")
    onTheirWay.push(() => {
      receive(ME, brought, id);
    });
  if (fate === "lost" || fate === "late") return lost();
  receive(ME, brought, id);
  if (fate === "landed") return lost();
  if (fate === "failed") return Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });
  return Response.json(book());
}

function Host() {
  const [orders, setOrders] = useState(book);
  const onSaid = (words: string) => void said.push(words);
  return createElement(OrderDrawer, { id: order.id, orders, onOrders: setOrders, onSaid, onClose: () => undefined });
}

const drawer = () => document.querySelector("dialog");
const named = (words: string) =>
  [...document.querySelectorAll("button")].filter(
    (each) => each.closest("[hidden]") === null && [each.textContent, each.getAttribute("aria-label")].includes(words),
  );
const isEarlierSaid = () => drawer()?.textContent.includes(copy.receive.earlierIn) ?? false;
const press = async (words: string) => {
  // Opening Receive takes away what was said before it.
  const wasSaid = isEarlierSaid() && words !== copy.receive.open;
  const found = named(words).at(-1);
  if (found === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    found.click();
    await answered();
  });
  // Drawn as that ends; the keyboard is handed on a frame or two after.
  await act(() => new Promise<void>((go) => setTimeout(go, 60)));
  if (!wasSaid && isEarlierSaid()) timesEarlier += 1;
};
const type = async (box: HTMLInputElement | null | undefined, words: string) => {
  if (!box) throw new Error("no box");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await answered();
  });
};

const isOffered = (words: string) => named(words).some((each) => !each.disabled);
const freightBox = () => {
  const label = [...(drawer()?.querySelectorAll("label") ?? [])].find((each) =>
    each.textContent.startsWith(copy.receive.freight),
  );
  return label?.control as HTMLInputElement | null | undefined;
};
const boxes = () => [...(drawer()?.querySelectorAll("fieldset input") ?? [])] as HTMLInputElement[];

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  forgetKept();
  [areReadsLost, fate, said, timesEarlier, pressed] = [false, "done", [], 0, null];
  [sentHere, heard, passed, onTheirWay, unread] = [new Set(), new Set(), new Set(), [], []];
  asRecorded = () => undefined;
  asAnswered = () => undefined;
  vi.stubGlobal("fetch", contractChecked("ops", api));
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

const send = async (count = "2", freight = "0") => {
  if (!isOffered(copy.receive.send) && isOffered(copy.receive.open)) await press(copy.receive.open);
  if (!isOffered(copy.receive.send)) return;
  if (boxes()[0]?.closest("fieldset")?.disabled !== true) {
    await type(boxes()[0], count);
    await type(freightBox(), freight);
  }
  await press(copy.receive.send);
};

const back = async () => {
  if (!isOffered(DISMISS.back)) return;
  await press(DISMISS.back);
  if (isOffered(LEAVING.yes)) await press(LEAVING.yes);
};

/** An order of its own for each test, as a lost receipt is kept for the page's life. */
async function openOrder(id: string) {
  order = { ...ORDER, id, state: "sent" };
  await act(async () => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, createElement(Host)));
    await answered();
  });
}

it.each([
  ["of another count", ["3", "0"]],
  ["of the same count, its freight changed", ["1", "500"]],
])("finds a second lost receipt after one that never landed, %s", async (what, first) => {
  await openOrder(`po-${what}`);
  fate = "lost";
  await send(...first);
  await back();
  fate = "landed";
  await send("1");
  expect([mine(), said.length]).toEqual([1, 1]);
  // The same again is a delivery of its own.
  fate = "done";
  await send("1");
  expect([mine(), said.length]).toEqual([2, 2]);
});

it.each([
  ["before the second is pressed", "pressed", [5, 0]],
  ["as the second is lost", "lost", [5, 0]],
  ["with the second in too", "both", [10, 0]],
])("says an earlier receipt is in, and brings no more in unsaid, where the first lands %s", async (what, when, now) => {
  await openOrder(`po-late-${when}`);
  fate = "late";
  await send("5");
  await back();
  await press(copy.receive.open);
  const land = () => {
    for (const each of onTheirWay) each();
  };
  if (when === "pressed") {
    land();
    fate = "done";
  } else {
    // Its answer is lost, and the first lands before the order is read for it.
    fate = when === "both" ? "landed" : "lost";
    asAnswered = land;
  }
  await send("5", "500");
  expect([inStock(), said.length], what).toEqual(now);
  expect(isEarlierSaid()).toBe(true);
  expect(isOffered(copy.receive.send)).toBe(false);
});

it("says an earlier receipt is in, with both on the order, where it lands as the next is recorded", async () => {
  await openOrder("po-late-during");
  fate = "late";
  await send("5");
  await back();
  await press(copy.receive.open);
  fate = "done";
  asRecorded = () => {
    for (const each of onTheirWay.splice(0)) each();
  };
  await send("5", "500");
  expect([inStock(), said.length]).toEqual([10, 0]);
  expect(isEarlierSaid()).toBe(true);
  expect(drawer()?.textContent.match(/5\saccepted/g)).toHaveLength(2);
});

it.each([
  ["with the orders", "done"],
  ["with nothing, and is found in them", "landed"],
] as const)("says so once found, where it lands after the next is answered %s", async (what, next) => {
  await openOrder(`po-late-after-${next}`);
  fate = "late";
  await send("5");
  await back();
  await press(copy.receive.open);
  fate = next;
  await send("5", "500");
  expect([inStock(), said.length], what).toEqual([5, 1]);
  for (const each of onTheirWay.splice(0)) each();
  await press(copy.receive.open);
  expect([inStock(), said.length], what).toEqual([10, 1]);
  expect(isEarlierSaid()).toBe(true);
  expect(isOffered(copy.receive.send)).toBe(false);
});

it("says nothing of one alike in every detail recorded on a second screen, before or after", async () => {
  await openOrder("po-second-screen");
  fate = "lost";
  await send("3");
  await back();
  await press(copy.receive.open);
  receive(ME, bringing(3));
  await send("3");
  expect([mine(), said.length, isEarlierSaid()]).toEqual([0, 0, false]);
  fate = "done";
  await send("3");
  expect([mine(), inStock(), said.length]).toEqual([1, 6, 1]);
});

it("is one receipt where the API failed after it was written, and it is pressed again before it is found", async () => {
  await openOrder("po-failed");
  areReadsLost = true;
  fate = "failed";
  await send("2");
  areReadsLost = false;
  await press(states.retry);
  expect([mine(), inStock(), said.length]).toEqual([1, 2, 1]);
});

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "brings each delivery in once, seed %i",
  async (seed) => {
    const next = numbers(seed);
    await openOrder(`po-${String(seed)}`);
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)] as T;
    const steps: string[] = [];
    const events: Record<string, () => Promise<void> | void> = {
      send: () => send(pick(["1", "2", "3"]), pick(["0", "500"])),
      back,
      /** Left with one in doubt, say, and the next delivery recorded. */
      another: async () => {
        await back();
        await send(pick(["1", "2", "3"]), pick(["0", "500"]));
      },
      open: () => (isOffered(copy.receive.open) ? press(copy.receive.open) : undefined),
      retry: () => (isOffered(states.retry) ? press(states.retry) : undefined),
      reads: () => {
        areReadsLost = !areReadsLost;
      },
      lands: () => {
        onTheirWay.shift()?.();
      },
      colleague: () => {
        receive("asha@maneman.in", bringing(2));
      },
      elsewhere: () => {
        receive(ME, bringing(pick([1, 2, 3])));
      },
    };
    const trail = () => `seed ${String(seed)}: ${steps.join(", ")}`;
    /** One step, and what it said held against what the API has. */
    const step = async (name: string) => {
      const [before, earlierBefore, inDoubt] = [said.length, timesEarlier, [...sentHere]];
      pressed = null;
      await events[name]?.();
      const isNew = inFromHere().filter((id) => !heard.has(id));
      if (said.length > before) {
        // Of one press alone, the very one where one was pressed.
        expect(isNew, `${trail()}: said to be in`).toHaveLength(1);
        const [one] = order.receipts.filter(({ id }) => id === isNew[0]);
        expect([null, one?.lines[0]?.received], `${trail()}: the one pressed`).toContain(pressed);
        expect(isNonePressed() && passed.has(isNew[0] ?? ""), `${trail()}: another recorded since`).toBe(false);
        heard.add(isNew[0] ?? "");
        for (const id of inDoubt) if (!heard.has(id)) passed.add(id);
      } else if (timesEarlier > earlierBefore) {
        expect(isNew.length, `${trail()}: said of an earlier one`).toBeGreaterThan(0);
        for (const id of isNew) heard.add(id);
        for (const id of inDoubt) if (!heard.has(id)) passed.add(id);
      }
      expect(unread, `${trail()}: sent with another in, and not said`).toEqual([]);
    };
    const names = [...Array<string>(4).fill("another"), "send", "send", "back", "open", ...Object.keys(events)];
    for (let nth = 0; nth < 12; nth += 1) {
      const name = pick(names);
      fate = pick(["done", "done", "lost", "late", "late", "landed", "failed"] as const);
      const landsMeanwhile = next() < 0.5;
      asRecorded = () => {
        if (landsMeanwhile) onTheirWay.shift()?.();
      };
      steps.push(["send", "another"].includes(name) ? `${fate}${landsMeanwhile ? " as one lands" : ""}` : name);
      await step(name);
    }
    // All answering again, what was in doubt is settled: each one in was said to be.
    [areReadsLost, fate, asRecorded] = [false, "done", () => undefined];
    for (const each of onTheirWay.splice(0)) each();
    for (const name of ["retry", "back", "open", "back", "open", "back", "open"]) await step(name);
    expect(
      [...inFromHere()].filter((id) => !heard.has(id)),
      `${trail()}, settled`,
    ).toEqual([]);
  },
  20_000,
);
