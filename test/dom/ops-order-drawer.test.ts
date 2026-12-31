// A purchase order in its drawer (apps/ops/src/purchasing/OrderDrawer.tsx): from the list or read by itself, each act
// asked at its foot, what one does as it is done, refused as the order has moved on, refused otherwise or never
// answered, and what is typed of a receipt asked after before it is lost. Every order in it is made up.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderDrawer } from "../../apps/ops/src/purchasing/OrderDrawer.tsx";
import type { Order, Orders } from "../../apps/ops/src/purchasing/types.ts";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { BOOK, ORDER } from "../../e2e/ops/purchasing-book.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { forgetKept } from "../../packages/ui/useLoad.ts";
import { DISMISS, LEAVING, states } from "../../packages/ui/words.ts";
import { receiptIdOf } from "../../src/lib/receipt-id.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const refusal = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });
const lost = () => Promise.reject(new TypeError("Failed to fetch"));

const bookOf = (...orders: Partial<Order>[]): Orders => ({
  ...BOOK,
  orders: orders.map((each) => ({ ...ORDER, ...each })),
});

const ME = "ops@maneman.in";
const SIGNED_IN = {
  ...{ signed_in_as: ME, sign_out: null, cities: [], every_city: true },
  staff: { enforced: false, listed: true, roles: [], may_call: [] },
};

/** What came of the order's line in a receipt, by whom. */
const receiptOf = (id: string, received: number, by = ME): Order["receipts"][number] => ({
  ...{ id, received_by: by, received_at: "2026-09-21T06:30:00.000Z", supplier_invoice: null },
  ...{ books: "next_sync", books_refused: null },
  lines: [
    {
      ...{ po_line_id: "pl-1", received, damaged: 0, qc_failed: 0 },
      ...{ lot_code: null, expires_on: null, landed_unit_paise: 4500 },
    },
  ],
});

let page: HTMLDivElement;
let root: Root;
/** The order as the API holds it, null where there is none; and whether its list leaves it out. */
let held: Order | null;
let isLeftOut: boolean;
/** What the next act is answered, by the key it was sent under, where it is not simply done. */
let answers: ((key: string) => Response | Promise<Response>) | null;
/** Each act the API was sent, by its path's last part; and how many times the orders were read. */
let sent: string[];
let reads: number;
let areReadsLost: boolean;
/** What a read of the orders waits for; null for one answered at once. */
let readsWait: Promise<void> | null;
let said: string[];
let closed: number;
/** What the page was read again whole for. */
let refreshed: string[];

const listed = () => bookOf(...(held === null || isLeftOut ? [] : [held]));

const AFTER: Readonly<Record<string, Partial<Order>>> = {
  approve: { state: "approved", approved_by: "asha@maneman.in" },
  send: { state: "sent" },
  close: { state: "closed" },
  cancel: { state: "cancelled", cancel_reason: "Wrong size" },
};

function api(url: string, init: RequestInit): Response | Promise<Response> {
  const { pathname, searchParams } = new URL(url, "https://ops.maneman.test");
  if (pathname === "/api/purchase-orders") {
    reads += 1;
    if (areReadsLost) return lost();
    if (readsWait !== null) return readsWait.then(() => Response.json(listed()));
    if (!searchParams.has("id")) return Response.json(listed());
    return Response.json(bookOf(...(held === null ? [] : [held])));
  }
  if (pathname === "/api/whoami") return Response.json(SIGNED_IN);
  if (init.method !== "POST") return refusal("unavailable", 503);
  const did = pathname.split("/").at(-1) ?? "";
  sent.push(did);
  if (answers !== null) return answers(new Headers(init.headers).get("Idempotency-Key") ?? "");
  if (held !== null) held = { ...held, ...AFTER[did] };
  return Response.json(listed());
}

function Host() {
  const [orders, setOrders] = useState(listed);
  return createElement(OrderDrawer, {
    ...{ id: ORDER.id, orders, onOrders: setOrders },
    onSaid: (words) => {
      said.push(words);
    },
    onClose: () => {
      closed += 1;
    },
  });
}

const show = async (order: Partial<Order> | null = {}) => {
  held = order === null ? null : { ...ORDER, ...order };
  await act(async () => {
    const asks = createElement(QuestionPlace, { value: QuestionDrawer }, createElement(Host));
    const refresh = (note: string | null) => {
      refreshed.push(note ?? "");
    };
    root.render(createElement(PageRefresh, { value: refresh }, asks));
    await answered();
  });
};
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
const alert = () => document.querySelector("[role=alert]")?.textContent;
const title = () => drawer()?.querySelector("h2");
const PO = copy.number(ORDER.number);
const APPROVE = copy.order.approveTotal("Rs. 2,548.80");

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  forgetKept();
  [isLeftOut, areReadsLost] = [false, false];
  [answers, readsWait, sent, said] = [null, null, [], []];
  [reads, closed, refreshed] = [0, 0, []];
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

describe("an order's drawer", () => {
  it("is one drawer named by the order, with its next step, and the rest as icons read out by name", async () => {
    await show();
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(title()?.textContent).toBe(`${PO} · Kesh Supplies`);
    expect(named(copy.order.approve)).toHaveLength(1);
    expect(named(copy.order.cancel)).toHaveLength(1);
    expect(named(copy.order.print)).toHaveLength(1);
    expect(named(copy.receive.close)).toHaveLength(0);
    expect(named(copy.receive.open)).toHaveLength(0);
    expect(reads).toBe(0);
  });

  it.each([
    ["drafted", copy.order.approve],
    ["approved", copy.order.send],
    ["sent", copy.receive.open],
    ["part_received", copy.receive.open],
    ["received", null],
    ["closed", null],
    ["cancelled", null],
  ] as const)("offers the one next step of an order %s", async (state, next) => {
    await show({ state });
    const mains = [copy.order.approve, copy.order.send, copy.receive.open].filter((each) => named(each).length > 0);
    expect(mains).toEqual(next === null ? [] : [next]);
    expect(named(copy.receive.close)).toHaveLength(state === "part_received" ? 1 : 0);
    expect(named(copy.order.print)).toHaveLength(1);
  });

  it("asks at its foot, sends nothing on the first press, and shows the order as it then stands", async () => {
    await show();
    await press(copy.order.approve);
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(drawer()?.textContent).toContain(copy.order.askApprove(PO));
    expect(sent).toEqual([]);

    await press(APPROVE);
    expect(sent).toEqual(["approve"]);
    expect(said).toEqual([copy.order.approved]);
    expect(drawer()?.textContent).not.toContain(copy.order.askApprove(PO));
    expect(named(copy.order.send)).toHaveLength(1);
    expect(document.activeElement).toBe(title());
    expect(closed).toBe(0);
  });

  it.each(["order_state", "same_approver"])(
    "refused as %s, its question goes, the order is read again, and why stands in the drawer",
    async (code) => {
      await show();
      await press(copy.order.approve);
      answers = () => {
        held = { ...ORDER, state: "approved", approved_by: "asha@maneman.in" };
        return refusal(code, 409);
      };
      await press(APPROVE);
      expect(reads).toBe(1);
      expect(drawer()?.textContent).not.toContain(copy.order.askApprove(PO));
      expect(alert()).toBe(copy.errors[code as keyof typeof copy.errors]);
      // Read into the drawer, which the page read again would take away.
      expect(refreshed).toEqual([]);
      expect(named(copy.order.send)).toHaveLength(1);
      expect(document.activeElement).toBe(title());

      // The next question asked takes the last one's refusal away.
      await press(copy.order.send);
      expect(alert()).toBeUndefined();
    },
  );

  it("refused for anything else, the question stays with why, and nothing is read", async () => {
    await show();
    await press(copy.order.approve);
    answers = () => refusal("not_permitted", 403);
    await press(APPROVE);
    expect(alert()).toBe(copy.errors.not_permitted);
    expect(named(APPROVE)).toHaveLength(1);
    expect(reads).toBe(0);
  });

  it("never answered, it says so, and the read behind it takes the question away where the act was done", async () => {
    await show();
    await press(copy.order.approve);
    answers = lost;
    await press(APPROVE);
    expect(alert()).toBe(copy.errors.unconfirmed);
    expect(reads).toBe(1);

    answers = () => {
      held = { ...ORDER, state: "approved", approved_by: "asha@maneman.in" };
      return lost();
    };
    await press(APPROVE);
    expect(drawer()?.textContent).not.toContain(copy.order.askApprove(PO));
    expect(named(copy.order.send)).toHaveLength(1);
  });

  it("cancels in a step with its reason, Back leaving the order as it was", async () => {
    await show({ state: "sent" });
    await press(copy.order.cancel);
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    await press(DISMISS.back);
    expect(named(copy.receive.open)).toHaveLength(1);
    expect(sent).toEqual([]);

    await press(copy.order.cancel);
    await press(copy.order.confirmCancel);
    expect(sent).toEqual([]);
    await type(drawer()?.querySelector("input"), "Wrong size");
    await press(copy.order.confirmCancel);
    expect(sent).toEqual(["cancel"]);
    expect(said).toEqual([copy.order.cancelled]);
    expect(drawer()?.textContent).toContain(copy.order.cancelledWhy("Wrong size"));
    expect(named(copy.order.print)).toHaveLength(1);
    expect(document.activeElement).toBe(title());
  });
});

describe("an order the list leaves out", () => {
  it("is read by itself into the same drawer, and again after each act", async () => {
    isLeftOut = true;
    await show({ state: "approved" });
    expect(title()?.textContent).toBe(`${PO} · Kesh Supplies`);
    expect(reads).toBe(1);
    const shown = drawer();
    await press(copy.order.send);
    await press(copy.order.sendNumber(PO));
    expect(sent).toEqual(["send"]);
    expect(named(copy.receive.open)).toHaveLength(1);
    expect(drawer()).toBe(shown);
  });

  it("says it did not load, to be tried again, and that there is none to open", async () => {
    isLeftOut = true;
    areReadsLost = true;
    await show(null);
    expect(title()?.textContent).toBe(copy.sheet.title);
    expect(named(states.retry)).toHaveLength(1);
    areReadsLost = false;
    await press(states.retry);
    expect(drawer()?.textContent).toContain(copy.sheet.missing);
  });

  it("comes into the drawer that waited for it, the keyboard on its title once tried again", async () => {
    isLeftOut = true;
    areReadsLost = true;
    await show({ state: "sent" });
    const waited = drawer();
    areReadsLost = false;
    await press(states.retry);
    expect(title()?.textContent).toBe(`${PO} · Kesh Supplies`);
    expect(drawer()).toBe(waited);
    expect(document.activeElement).toBe(title());
    expect(named(copy.receive.open)).toHaveLength(1);
  });
});

describe("receiving", () => {
  it("is a step of the drawer that starts at what is left, and asks before typed figures are lost", async () => {
    await show({ state: "sent" });
    await press(copy.receive.open);
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(boxes()[0]?.value).toBe("48");
    await press(DISMISS.back);
    expect(boxes()).toHaveLength(0);

    await press(copy.receive.open);
    await type(boxes()[0], "24");
    await press(DISMISS.back);
    expect(drawer()?.textContent).toContain(LEAVING.asks.changing);
    await press(LEAVING.no);
    expect(boxes()[0]?.value).toBe("24");
    await press(DISMISS.back);
    await press(LEAVING.yes);
    expect(boxes()).toHaveLength(0);
    expect(sent).toEqual([]);
  });

  it("refused as the order has moved on, goes back to it as it now is, with why", async () => {
    await show({ state: "sent" });
    await press(copy.receive.open);
    answers = () => {
      held = { ...ORDER, state: "cancelled", cancel_reason: "Wrong size" };
      return refusal("order_state", 409);
    };
    await press(copy.receive.send);
    expect(drawer()?.querySelector("fieldset")).toBeNull();
    expect(alert()).toBe(copy.errors.order_state);
    expect(drawer()?.textContent).toContain(copy.states.cancelled);
    expect(refreshed).toEqual([]);
    expect(closed).toBe(0);
  });

  const boxes = () => [...(drawer()?.querySelectorAll("fieldset input") ?? [])] as HTMLInputElement[];
  const record = () => named(copy.receive.send).at(0);
  /** The receipt in and its answer lost: under its press's own key, or one of a colleague's instead. */
  const landing =
    (id?: string, by = ME) =>
    async (key: string) => {
      held = { ...ORDER, state: "part_received", receipts: [receiptOf(id ?? (await receiptIdOf(key)), 24, by)] };
      return lost();
    };
  const press24 = async () => {
    await press(copy.receive.open);
    await type(boxes()[0], "24");
    await press(copy.receive.send);
  };

  it("never answered though it is in, is found in the order, said to be in, and not sent again", async () => {
    await show({ id: "po-1", state: "sent" });
    answers = landing();
    await press24();
    expect(sent).toEqual(["receipts"]);
    expect(said).toEqual([copy.receive.done]);
    expect(drawer()?.querySelector("fieldset")).toBeNull();
    expect(drawer()?.textContent).toMatch(/24\saccepted/);
  });

  it("answered with nothing, as the orders could not be read after it, is in", async () => {
    await show({ state: "sent" });
    answers = () => {
      held = { ...ORDER, state: "part_received", receipts: [receiptOf("rc-1", 24)] };
      return new Response(null, { status: 204 });
    };
    await press24();
    expect(said).toEqual([copy.receive.done]);
    expect(drawer()?.textContent).toMatch(/24\saccepted/);
  });

  it("answered with nothing, takes no second tap while the orders are read again", async () => {
    await show({ state: "sent" });
    const read = Promise.withResolvers<undefined>();
    answers = () => {
      held = { ...ORDER, state: "part_received", receipts: [receiptOf("rc-1", 24)] };
      readsWait = read.promise;
      return new Response(null, { status: 204 });
    };
    await press24();
    await act(async () => {
      record()?.click();
      await answered();
    });
    expect(sent).toEqual(["receipts"]);
    await act(async () => {
      read.resolve(undefined);
      await answered();
    });
    expect(said).toEqual([copy.receive.done]);
    expect(drawer()?.textContent).toMatch(/24\saccepted/);
  });

  it("never answered and not in, a colleague's alike not taken for it, holds its boxes for the same press", async () => {
    await show({ state: "sent" });
    answers = landing(await receiptIdOf("a colleague's press"), "asha@maneman.in");
    await press24();
    expect(said).toEqual([]);
    expect(alert()).toBe(copy.receive.errors.unconfirmed);
    expect(drawer()?.querySelector("fieldset")?.disabled).toBe(true);
    expect(record()?.disabled).toBe(false);
    answers = () => Response.json(listed());
    await press(copy.receive.send);
    expect(sent).toEqual(["receipts", "receipts"]);
    expect(said).toEqual([copy.receive.done]);
  });

  it("never answered and the order not read, records nothing more until it is read, left and opened again too", async () => {
    await show({ state: "sent" });
    answers = (key) => {
      areReadsLost = true;
      return landing()(key);
    };
    await press24();
    expect(record()?.disabled).toBe(true);
    await press(DISMISS.back);
    await press(LEAVING.yes);

    await press(copy.receive.open);
    expect(record()?.disabled).toBe(true);
    areReadsLost = false;
    await press(states.retry);
    expect(sent).toEqual(["receipts"]);
    expect(said).toEqual([copy.receive.done]);
  });

  it("never answered and the order full, is said to be in once the order is opened again, over any step", async () => {
    await show({ state: "sent" });
    answers = async (key) => {
      areReadsLost = true;
      held = { ...ORDER, state: "received", receipts: [receiptOf(await receiptIdOf(key), 48)] };
      return lost();
    };
    await press(copy.receive.open);
    await press(copy.receive.send);
    act(() => {
      root.render(null);
    });
    areReadsLost = false;
    await show({ ...held, state: "received" });
    expect(said).toEqual([copy.receive.done]);
    expect(named(copy.receive.open)).toHaveLength(0);
    expect(sent).toEqual(["receipts"]);
    // Said once.
    act(() => {
      root.render(null);
    });
    await show({ ...held });
    expect(said).toEqual([copy.receive.done]);
  });

  it("never answered, is found by the order's next read, and a step open by then stays", async () => {
    const receipts = [receiptOf("rc-0", 12, "asha@maneman.in")];
    const before: Partial<Order> = { state: "part_received", receipts };
    await show(before);
    let landed = held;
    answers = async (key) => {
      areReadsLost = true;
      landed = { ...ORDER, ...before, receipts: [...receipts, receiptOf(await receiptIdOf(key), 24)] };
      return lost();
    };
    await press24();
    act(() => {
      root.render(null);
    });
    areReadsLost = false;
    const read = Promise.withResolvers<undefined>();
    readsWait = read.promise;
    await show(before);
    await press(copy.receive.close);
    held = landed;
    await act(async () => {
      read.resolve(undefined);
      await answered();
    });
    expect(said).toEqual([copy.receive.done]);
    expect(drawer()?.textContent).toContain(copy.receive.askClose(PO));
  });

  it("refused as the order is delivered elsewhere since, keeps what is typed, and says why", async () => {
    await show({ state: "sent" });
    answers = () => refusal("order_state", 409);
    await press24();
    expect(boxes()[0]?.value).toBe("24");
    expect(alert()).toBe(copy.errors.order_state);
    expect(refreshed).toEqual([]);
  });

  it("recorded, goes back to the order as it now stands, with what to do next said", async () => {
    await show({ state: "sent" });
    await press(copy.receive.open);
    answers = () => {
      held = { ...ORDER, state: "received", lines: ORDER.lines.map((line) => ({ ...line, received: 48 })) };
      return Response.json(listed());
    };
    await press(copy.receive.send);
    expect(sent).toEqual(["receipts"]);
    expect(said).toEqual([copy.receive.done]);
    expect(drawer()?.querySelector("fieldset")).toBeNull();
    expect(named(copy.receive.open)).toHaveLength(0);
    expect(document.activeElement).toBe(title());
  });
});
