// The Home the phone keeps, as a fit is paid for (apps/app/src/home/fit-answers.ts): forgotten once it is paid for or was
// free, and read again after that, and left where Checkout was closed unpaid or the API would not start it.

import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Paid } from "../../apps/app/src/booking/checkout.ts";
import { useFitAnswers, type Approval } from "../../apps/app/src/home/fit-answers.ts";
import { contractChecked } from "./contract-fetch.ts";
import { renderHook } from "./render-hook.ts";

const did = vi.hoisted((): { order: string[]; outcome: Paid } => ({ order: [], outcome: "paid" }));
vi.mock("../../apps/app/src/booking/checkout.ts", () => ({
  loadCheckout: () => Promise.resolve(),
  pay: () => Promise.resolve(did.outcome),
}));
vi.mock("../../apps/app/src/lib/usage.ts", () => ({ usage: vi.fn() }));
vi.mock("../../apps/app/src/session.ts", () => ({ useSession: () => ({ refresh: () => did.order.push("read") }) }));

const PAY = {
  kind: "pay",
  checkout: {
    ...{ key_id: "rzp_test_key", order_id: "order_test_1", amount: 200_000, currency: "INR", name: "Mane Man" },
    ...{ description: "First fit", prefill: { name: "Rohit Malhotra", contact: "+919810000001" } },
  },
};
let answer: () => Response;

beforeEach(() => {
  did.order = [];
  vi.stubGlobal("caches", {
    delete: () => {
      did.order.push("emptied");
      return Promise.resolve(true);
    },
  });
  vi.stubGlobal(
    "fetch",
    contractChecked("client", () => answer()),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { how: "paid", outcome: "paid", gives: () => Response.json(PAY), order: ["emptied", "read"] },
  { how: "free", outcome: "paid", gives: () => Response.json({ kind: "free" }), order: ["emptied", "read"] },
  { how: "closed unpaid", outcome: "dismissed", gives: () => Response.json(PAY), order: [] },
  { how: "failed", outcome: "failed", gives: () => Response.json(PAY), order: [] },
  {
    how: "refused by the API",
    outcome: "paid",
    order: ["read"],
    gives: () => Response.json({ error: { code: "fit_not_asked", request_id: "r" } }, { status: 409 }),
  },
] as const)("$how: $order", async ({ outcome, gives, order }) => {
  [did.outcome, answer] = [outcome, gives];
  const fit = renderHook(() => useFitAnswers("11111111-1111-4111-8111-111111111111", { price: null } as Approval));
  await act(async () => {
    await fit.current().approve();
  });
  fit.unmount();
  expect(did.order).toEqual(order);
});
