// The discount code on Review (apps/app/src/booking/useHoldCode.ts): put on and taken off, refused, and an answer that never
// came, after which the hold itself says whether it has the code. Every name, number and code is made up.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Hold } from "../../apps/app/src/api.ts";
import { useHoldCode } from "../../apps/app/src/booking/useHoldCode.ts";
import { booking } from "../../apps/app/src/content.ts";
import { holdOf } from "./app-holds.ts";
import { somebodyIn } from "./app-somebody-in.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered, renderHook } from "./render-hook.ts";

const errors = booking.pay.code.errors;
const CODED = holdOf({
  discount: {
    code: "WINTER10",
    amount_ex_gst: 20000,
    list_price: { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 },
  },
});
const lost = () => Promise.reject(new TypeError("no network"));
const refused = (code: string, status: number) => () =>
  Response.json({ error: { code, request_id: "r-1" } }, { status });
const as = (hold: Hold) => () => Response.json(hold);

let drawn: Hold[];

beforeEach(somebodyIn);
beforeEach(() => {
  drawn = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

type Answer = () => Response | Promise<Response>;

/** One press, typed as a person may, over the API's answer to it and to the hold read after; what is said, and drawn. */
async function press(how: "apply" | "remove", answer: Answer, read: Answer) {
  let reads = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("client", (_url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") !== "GET") return answer();
      reads += 1;
      return read();
    }),
  );
  let overPay: string | null = null;
  const code = renderHook(() =>
    useHoldCode(
      holdOf(),
      (hold) => drawn.push(hold),
      (work) => work(),
      (why) => (overPay = why),
    ),
  );
  await act(async () => {
    if (how === "apply") {
      code.current().add();
      await code.current().apply(" winter10 ");
    } else await code.current().remove();
  });
  await answered();
  const { doing, refused } = code.current();
  const said = how === "apply" ? refused : overPay;
  code.unmount();
  return { doing, said, reads, onIt: drawn.map((hold) => hold.discount?.code ?? null) };
}

it.each<[string, "apply" | "remove", Answer, Answer, object]>([
  ["on", "apply", as(CODED), lost, { doing: "nothing", said: null, reads: 0, onIt: ["WINTER10"] }],
  ["off", "remove", as(holdOf()), lost, { doing: "nothing", said: null, reads: 0, onIt: [null] }],
  [
    "refused, still typed",
    "apply",
    refused("code_not_applicable", 422),
    lost,
    { doing: "typing", said: errors.code_not_applicable, reads: 0, onIt: [] },
  ],
  ["on, its answer lost", "apply", lost, as(CODED), { doing: "nothing", said: null, reads: 1, onIt: ["WINTER10"] }],
  [
    "not on, its answer lost",
    "apply",
    lost,
    as(holdOf()),
    { doing: "typing", said: errors.unknown, reads: 1, onIt: [null] },
  ],
  ["lost, the hold not read", "apply", lost, lost, { doing: "typing", said: errors.unknown, reads: 1, onIt: [] }],
  ["off, its answer lost", "remove", lost, as(holdOf()), { doing: "nothing", said: null, reads: 1, onIt: [null] }],
  [
    "not off, its answer lost",
    "remove",
    lost,
    as(CODED),
    { doing: "nothing", said: errors.unknown, reads: 1, onIt: ["WINTER10"] },
  ],
  [
    "on already, pressed again after a lost answer",
    "apply",
    refused("already_discounted", 409),
    as(CODED),
    { doing: "nothing", said: null, reads: 1, onIt: ["WINTER10"] },
  ],
  [
    "refused as the time ran out",
    "apply",
    refused("hold_expired", 409),
    as(holdOf({ state: "expired" })),
    { doing: "typing", said: errors.hold_expired, reads: 1, onIt: [] },
  ],
])("leaves the code %s", async (_, how, answer, read, expected) => {
  expect(await press(how, answer, read)).toEqual(expected);
});
