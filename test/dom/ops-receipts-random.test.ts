// Receipts recorded by chance, the same for each seed (apps/ops/src/purchasing/useReceipt.ts): answered, lost before or
// after they were written, landing late, failed, their order read or not, left by Back, and others of the same things
// recorded meanwhile, by a colleague or on a second screen; and, as while a release is made, written by an API whose
// receipts name no press. Whatever comes, a press is one receipt, what is said of it is
// said of it alone, and none goes while another is in unsaid. Every order in it is made up.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderDrawer } from "../../apps/ops/src/purchasing/OrderDrawer.tsx";
import type { Order, Orders } from "../../apps/ops/src/purchasing/types.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { BOOK, ORDER } from "../../e2e/ops/purchasing-book.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { CLOSE, DISMISS, LEAVING, states } from "../../packages/ui/words.ts";
import { isOfPress, receiptIdOf } from "../../src/lib/receipt-id.ts";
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
/** What each answer waits for on its way back. */
let onTheWay: Promise<void>;
/** What becomes of the next receipt sent. */
let fate: "done" | "lost" | "late" | "landed" | "failed" | "empty";
/** Whether the API that answers makes a receipt's ID of its press, or of nothing, as another version does. */
let namesPresses: boolean;
/** The presses whose answer the API keeps, to play back: every one it wrote, but for one that failed after it. */
let kept: Set<string>;
/** The press each receipt sent from here is of, by its ID. */
let pressOf: Map<string, string>;
/** The receipts sent from this page, in or not. */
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
/** Receipts of others that name no press, and are not said yet: each may be one lost here. */
let unnamed: Set<string>;
/** The presses a person was told to check for; those sent before the step they are in; and what was said wrongly. */
let warned: Set<string>;
let inDoubt: readonly string[];
let wrong: string[];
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

/** An ID as another press's would be. */
const anothers = () => String(order.receipts.length + 1).padStart(36, "0");

const receive = (by: string, { lines: [brought] }: Brought, id = anothers()) => {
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
const isNewIn = () => inFromHere().filter((id) => !heard.has(id));
/** Held against what the API has as it is said: one press alone is in, the very one where one was pressed. */
function heardOne(): void {
  const isNew = isNewIn();
  const [one = ""] = isNew;
  const brought = order.receipts.find(({ id }) => id === one)?.lines[0]?.received;
  if (isNew.length !== 1) wrong.push(`${String(isNew.length)} in, said to be one`);
  if (pressed !== null && brought !== pressed) wrong.push("not the one pressed");
  if (isNonePressed() && passed.has(one)) wrong.push("another recorded since");
  heard.add(one);
  // Its order not read since, the page cannot tell it by an ID that names no press, and may say it once more.
  if (areReadsLost && !isOfPress(one)) unnamed.add(one);
  for (const id of inDoubt) if (!heard.has(id)) passed.add(id);
}
function heardEarlier(): void {
  const isNew = isNewIn();
  if (isNew.length + unnamed.size === 0) wrong.push("no earlier one is in");
  unnamed.clear();
  for (const id of isNew) {
    heard.add(id);
    warned.add(pressOf.get(id) ?? "");
  }
  for (const id of inDoubt) if (!heard.has(id)) passed.add(id);
}
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

async function api(url: string, init: RequestInit): Promise<Response> {
  if (url.includes("whoami")) return Response.json(SIGNED_IN);
  if (init.method !== "POST") {
    const read = areReadsLost ? null : Response.json(book());
    await onTheWay;
    return read ?? lost();
  }
  const answer = answerTo(init, await receiptIdOf(new Headers(init.headers).get("Idempotency-Key") ?? ""));
  asAnswered();
  await onTheWay;
  return answer ?? lost();
}

/** What a receipt sent is answered, or null where its answer is lost: it fails as it is due back, never before. */
function answerTo(init: RequestInit, sent: string): Response | null {
  const brought = JSON.parse(init.body as string) as Brought;
  const [id, becomes] = [namesPresses ? sent : crypto.randomUUID(), fate];
  pressed = brought.lines[0]?.received ?? 0;
  sentHere.add(id);
  pressOf.set(id, sent);
  if (inFromHere().some((each) => pressOf.get(each) !== sent && !heard.has(each))) unread.push(sent);
  asRecorded();
  const write = () => {
    if (kept.has(sent)) return;
    receive(ME, brought, id);
    if (becomes !== "failed") kept.add(sent);
  };
  if (becomes === "late") onTheirWay.push(write);
  if (becomes === "lost" || becomes === "late") return null;
  const isPlayedBack = kept.has(sent);
  write();
  if (becomes === "landed") return null;
  if (becomes === "failed" && !isPlayedBack) {
    return Response.json({ error: { code: "internal_error", request_id: "r" } }, { status: 500 });
  }
  return becomes === "empty" ? new Response(null, { status: 204 }) : Response.json(book());
}

function Host() {
  const [orders, setOrders] = useState(book);
  const [isOpen, setIsOpen] = useState(true);
  const onSaid = (words: string) => {
    said.push(words);
    heardOne();
  };
  const onClose = () => {
    setIsOpen(false);
  };
  return isOpen ? createElement(OrderDrawer, { id: order.id, orders, onOrders: setOrders, onSaid, onClose }) : null;
}

const drawer = () => document.querySelector("dialog");
const named = (words: string) =>
  [...document.querySelectorAll("button")].filter(
    (each) => each.closest("[hidden]") === null && [each.textContent, each.getAttribute("aria-label")].includes(words),
  );
const isEarlierSaid = () => drawer()?.textContent.includes(copy.receive.earlierIn) ?? false;
/** Counts an earlier receipt as said once each time its words come on screen. */
let isShown = false;
const look = () => {
  if (!isShown && isEarlierSaid()) {
    timesEarlier += 1;
    heardEarlier();
  }
  isShown = isEarlierSaid();
};
const press = async (words: string) => {
  // Opening Receive takes away what was said before it.
  if (words === copy.receive.open) isShown = false;
  const found = named(words).at(-1);
  if (found === undefined) throw new Error(`no button "${words}"`);
  await act(async () => {
    found.click();
    await answered();
  });
  // Drawn as that ends; the keyboard is handed on a frame or two after.
  await act(() => new Promise<void>((go) => setTimeout(go, 60)));
  look();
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
  [namesPresses, kept] = [true, new Set()];
  [unnamed, warned, inDoubt, wrong] = [new Set(), new Set(), [], []];
  pressOf = new Map();
  asRecorded = () => undefined;
  asAnswered = () => undefined;
  onTheWay = Promise.resolve();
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
  await openPage();
}

/** The page as it is come to, its order's drawer open. */
let visits = 0;
async function openPage() {
  visits += 1;
  isShown = false;
  await act(async () => {
    root.render(createElement(QuestionPlace, { value: QuestionDrawer }, createElement(Host, { key: visits })));
    await answered();
  });
  look();
}

/** Does something, and `leaves` before any answer to it is back; once they are, the order is opened again. */
async function leavingAs(does: () => Promise<void>, leaves: () => Promise<void> | void) {
  let arrive: () => void = () => undefined;
  onTheWay = new Promise((go) => (arrive = go));
  await does();
  await leaves();
  onTheWay = Promise.resolve();
  await act(async () => {
    arrive();
    await answered();
  });
  await act(() => new Promise<void>((go) => setTimeout(go, 60)));
  look();
}
const cross = () => (isOffered(CLOSE) ? press(CLOSE) : undefined);
const goElsewhere = () => {
  act(() => {
    root.render(null);
  });
};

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

describe("left while a receipt lost before is looked for", () => {
  /** Two lost and landed late; or one, written by an API whose receipts name no press. */
  const lose = async (which: string) => {
    await openOrder(`po-left-${which}`);
    fate = "late";
    namesPresses = which.startsWith("two");
    await send("5");
    if (namesPresses) await send("5", "500");
    await back();
    if (namesPresses) {
      await send("5", "500");
      await back();
    }
    for (const each of onTheirWay.splice(0)) each();
    fate = "done";
  };
  it.each(["two by the cross", "one by the cross"])(
    "%s, stays till it has said an earlier one is in",
    async (which) => {
      await lose(which);
      await leavingAs(() => press(copy.receive.open), cross);
      expect([isEarlierSaid(), isOffered(copy.receive.send)]).toEqual([true, false]);
    },
  );

  it.each(["two by Back, then the cross", "one by Back, then the cross", "two for elsewhere", "one for elsewhere"])(
    "%s, says so as the order is next opened, and records nothing before",
    async (which) => {
      await lose(which);
      await leavingAs(
        () => press(copy.receive.open),
        async () => {
          if (which.endsWith("elsewhere")) {
            goElsewhere();
            return;
          }
          await back();
          await cross();
        },
      );
      const [before, wasSaid] = [inStock(), isEarlierSaid()];
      await openPage();
      expect([isEarlierSaid() || wasSaid, isOffered(copy.receive.send), inStock()]).toEqual([true, false, before]);
    },
  );
});

describe("written by an API whose receipts name no press", () => {
  it("is said to be an earlier one, and a second box of the same things is counted", async () => {
    await openOrder("po-unnamed-second-box");
    [namesPresses, fate] = [false, "landed"];
    await send("5");
    expect([inStock(), said.length, timesEarlier]).toEqual([5, 0, 1]);
    for (const names of [true, false]) {
      [namesPresses, fate] = [names, "done"];
      await send("5");
    }
    expect([inStock(), said.length, timesEarlier]).toEqual([15, 2, 1]);
  });

  it.each([
    ["then by one that names it", false],
    ["after one that names it", true],
  ])("is never said to be the one pressed where its key was let go and it is in twice, %s", async (what, isNamed) => {
    await openOrder(`po-unnamed-twice-${String(isNamed)}`);
    [namesPresses, fate] = [isNamed, "late"];
    await send("5");
    for (const each of onTheirWay.splice(0)) each();
    kept.clear();
    [namesPresses, fate] = [!isNamed, "done"];
    await send("5");
    expect([inStock(), said.length, timesEarlier], what).toEqual([10, 0, 1]);
  });

  it("is said to be an earlier one where it is found beside the one pressed, whose answer is lost too", async () => {
    await openOrder("po-unnamed-beside");
    [namesPresses, fate] = [false, "late"];
    await send("5");
    for (const each of onTheirWay.splice(0)) each();
    kept.clear();
    [namesPresses, fate] = [true, "landed"];
    await send("5");
    expect([inStock(), said.length, timesEarlier]).toEqual([10, 0, 1]);
  });

  it("is played back where the same is pressed again before it is found, and said to be in", async () => {
    await openOrder("po-unnamed-again");
    [namesPresses, fate] = [false, "late"];
    await send("5");
    for (const each of onTheirWay.splice(0)) each();
    fate = "done";
    await send("5");
    expect([inStock(), said.length, timesEarlier]).toEqual([5, 1, 0]);
  });

  it("is said to be in where it is the one pressed, another lost before it that never landed", async () => {
    await openOrder("po-unnamed-own");
    fate = "lost";
    await send("3");
    await back();
    [namesPresses, fate] = [false, "done"];
    await send("5");
    expect([inStock(), said.length, timesEarlier]).toEqual([5, 1, 0]);
    // Known by then, it is not said again as Receive opens.
    await press(copy.receive.open);
    expect([isEarlierSaid(), isOffered(copy.receive.send)]).toEqual([false, true]);
  });

  it("by a colleague, is said once while one is lost here, and not at all where none is", async () => {
    await openOrder("po-unnamed-colleague");
    receive("asha@maneman.in", bringing(2), crypto.randomUUID());
    await send("1");
    expect([said.length, timesEarlier]).toEqual([1, 0]);
    fate = "lost";
    await send("3");
    receive("asha@maneman.in", bringing(2), crypto.randomUUID());
    await back();
    expect([isEarlierSaid(), isOffered(copy.receive.send)]).toEqual([true, false]);
    await press(copy.receive.open);
    expect([timesEarlier, isOffered(copy.receive.send)]).toEqual([1, true]);
  });
});

it("says nothing of one answered as in, one still in doubt, till the order can be read", async () => {
  await openOrder("po-answered-unread");
  fate = "late";
  await send("5");
  for (const each of onTheirWay.splice(0)) each();
  [areReadsLost, fate] = [true, "empty"];
  await send("5");
  expect([said.length, isOffered(states.retry)]).toEqual([0, true]);
  areReadsLost = false;
  await press(states.retry);
  expect([mine(), said.length, timesEarlier]).toEqual([1, 1, 0]);
});

it("holds its boxes where another is in doubt and the order cannot be read after it", async () => {
  await openOrder("po-other-unread");
  fate = "lost";
  await send("5");
  await back();
  fate = "empty";
  asRecorded = () => {
    areReadsLost = true;
  };
  await send("3");
  expect([said.length, isOffered(states.retry), boxes()[0]?.closest("fieldset")?.disabled]).toEqual([0, true, true]);
  areReadsLost = false;
  await press(states.retry);
  expect([mine(), said.length, timesEarlier]).toEqual([1, 1, 0]);
});

it.each(Array.from({ length: 40 }, (_, nth) => nth + 1))(
  "brings each delivery in once, seed %i",
  async (seed) => {
    const next = numbers(seed);
    await openOrder(`po-${String(seed)}`);
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)] as T;
    const steps: string[] = [];
    const idOfAnother = () => {
      if (namesPresses) return anothers();
      const id = crypto.randomUUID();
      unnamed.add(id);
      return id;
    };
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
        receive("asha@maneman.in", bringing(2), idOfAnother());
      },
      elsewhere: () => {
        receive(ME, bringing(pick([1, 2, 3])), idOfAnother());
      },
      /** Left with a look or a press on its way, one lost landed by then as often as not, and come back to. */
      leaves: async () => {
        if (next() < 0.7) for (const each of onTheirWay.splice(0)) each();
        const wayOut = pick([
          goElsewhere,
          cross,
          back,
          async () => {
            await back();
            await cross();
          },
        ]);
        await leavingAs(() => send(pick(["1", "2", "3"]), pick(["0", "500"])), wayOut);
        if (drawer() === null) await openPage();
      },
      /** The other version answers from here on, as a release is made or gone back. */
      version: () => {
        namesPresses = !namesPresses;
      },
    };
    const trail = () => `seed ${String(seed)}: ${steps.join(", ")}`;
    /** One step, and what was said in it. */
    const step = async (name: string) => {
      inDoubt = [...sentHere];
      pressed = null;
      await events[name]?.();
      expect(wrong, trail()).toEqual([]);
      expect(unread, `${trail()}: sent with another in, and not said`).toEqual([]);
    };
    const names = [
      ...Array<string>(4).fill("another"),
      ...["send", "send", "back", "open", ...Array<string>(6).fill("leaves")],
      ...Object.keys(events),
    ];
    for (let nth = 0; nth < 12; nth += 1) {
      const name = pick(names);
      fate = pick(["done", "done", "lost", "late", "late", "landed", "failed", "empty"] as const);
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
    const presses = inFromHere().map((id) => pressOf.get(id) ?? "");
    const inTwice = presses.filter((each, at) => presses.indexOf(each) !== at);
    expect(
      inTwice.filter((each) => !warned.has(each)),
      `${trail()}: a box in twice, unsaid`,
    ).toEqual([]);
  },
  20_000,
);
