// Receipts recorded by chance, the same for each seed (apps/ops/src/purchasing/useReceipt.ts): answered, lost before or
// after they were written, failed, their order read or not, left by Back, and a colleague's of the same things meanwhile.
// Whatever comes, a delivery is brought in once. Every order in it is made up.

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
let fate: "done" | "lost" | "landed" | "failed";
/** The keys whose receipt is in, as the API keeps them. */
let kept: Set<string>;
let said: string[];
/** How many the last receipt pressed brings; null where none was since it was last asked. */
let pressed: number | null;

/** What a receipt brings: how many of the one thing ordered, and its freight, which the order does not show. */
interface Brought {
  readonly lines: readonly { readonly received: number }[];
}
const bringing = (received: number): Brought => ({ lines: [{ received }] });

const receive = (by: string, { lines: [brought] }: Brought) => {
  const id = `rc-${String(order.receipts.length + 1)}`;
  const line = { po_line_id: "pl-1", received: brought?.received ?? 0, damaged: 0, qc_failed: 0 };
  const receipt: Order["receipts"][number] = {
    ...{ id, received_by: by, received_at: "2026-09-21T06:30:00.000Z", supplier_invoice: null },
    ...{ books: "next_sync", books_refused: null },
    lines: [{ ...line, lot_code: null, expires_on: null, landed_unit_paise: 4500 }],
  };
  order = { ...order, state: "part_received", receipts: [...order.receipts, receipt] };
};
const mine = () => order.receipts.filter((each) => each.received_by === ME).length;
const book = (): Orders => ({ ...BOOK, orders: [order] });
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

function api(url: string, init: RequestInit): Response | Promise<Response> {
  if (url.includes("whoami")) return Response.json(SIGNED_IN);
  if (init.method !== "POST") return areReadsLost ? lost() : Response.json(book());
  const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
  const brought = JSON.parse(init.body as string) as Brought;
  pressed = brought.lines[0]?.received ?? 0;
  if (fate === "lost") return lost();
  if (!kept.has(key)) receive(ME, brought);
  if (fate !== "failed") kept.add(key);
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
const press = async (words: string) => {
  const found = named(words).at(-1);
  if (found === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    found.click();
    await answered();
  });
  // Drawn as that ends; the keyboard is handed on a frame or two after.
  await act(() => new Promise<void>((go) => setTimeout(go, 60)));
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
  [areReadsLost, fate, kept, said, pressed] = [false, "done", new Set(), [], null];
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

it("says one is in only where it is the one pressed, another lost before it recorded on a second screen", async () => {
  await openOrder("po-second-screen");
  fate = "lost";
  await send("3");
  await back();
  await press(copy.receive.open);
  receive(ME, bringing(3));
  await send("1");
  expect([mine(), said.length]).toEqual([1, 0]);
  fate = "done";
  await send("1");
  expect([mine(), said.length]).toEqual([2, 1]);
});

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "brings each delivery in once, seed %i",
  async (seed) => {
    const next = numbers(seed);
    await openOrder(`po-${String(seed)}`);
    const pick = (from: readonly string[]) => from[Math.floor(next() * from.length)];
    const steps: string[] = [];
    const events: Record<string, () => Promise<void> | void> = {
      send: () => send(pick(["1", "2", "3"]), pick(["0", "500"])),
      back,
      open: () => (isOffered(copy.receive.open) ? press(copy.receive.open) : undefined),
      retry: () => (isOffered(states.retry) ? press(states.retry) : undefined),
      reads: () => {
        areReadsLost = !areReadsLost;
      },
      colleague: () => {
        receive("asha@maneman.in", bringing(2));
      },
    };
    /** Half the runs begin with one lost, Receive opened again, and a second screen where its person records it too. */
    const first = 3;
    let elsewhere = 0;
    const hasSecondScreen = seed % 2 === 0;
    if (hasSecondScreen)
      events.elsewhere = () => {
        elsewhere += 1;
        receive(ME, bringing(first));
      };
    /** The receipts already said to be in. */
    const told = new Set<string>();
    const names = ["send", "send", "send", "back", "back", "open", ...Object.keys(events)];
    if (hasSecondScreen) names.push("elsewhere", "elsewhere");
    for (let nth = 0; nth < (hasSecondScreen ? 10 : 8); nth += 1) {
      const isSet = hasSecondScreen && nth < 4;
      const name =
        (isSet ? ["first", "back", "open", "elsewhere"][nth] : names[Math.floor(next() * names.length)]) ?? "send";
      fate = (["done", "lost", "landed", "failed"] as const)[Math.floor(next() * 4)] ?? "done";
      steps.push(name === "send" ? fate : name);
      const before = said.length;
      pressed = null;
      if (name === "first") fate = "lost";
      await (name === "first" ? send(String(first)) : events[name]?.());
      const trail = `seed ${String(seed)}: ${steps.join(", ")}`;
      if (said.length > before) {
        const isIt = ({ id, received_by: by, lines }: Order["receipts"][number]) =>
          by === ME && !told.has(id) && (pressed === null || lines[0]?.received === pressed);
        const one = order.receipts.findLast(isIt);
        expect(one, `${trail}: said to be in`).toBeDefined();
        told.add(one?.id ?? "");
      }
      // One may be in and not yet heard of; never two, but for those of the second screen.
      expect(said.length, trail).toBeLessThanOrEqual(mine());
      expect(mine() - said.length, trail).toBeLessThanOrEqual(1 + elsewhere);
    }
    // All answering again, what was in doubt is settled, and each one in was said to be.
    [areReadsLost, fate] = [false, "done"];
    await events.retry?.();
    await send();
    const untold = mine() - said.length;
    expect(untold >= 0 && untold <= elsewhere, `seed ${String(seed)}: ${steps.join(", ")}, settled`).toBe(true);
  },
  20_000,
);
