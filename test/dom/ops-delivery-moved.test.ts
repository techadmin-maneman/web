// Where an order is delivered (apps/ops/src/purchasing/purchasing-api.ts): a move whose answer was lost is never played
// back once the order has been moved since. The API here answers a key it has seen as it first did, as mm-api does.

import { afterEach, expect, it, vi } from "vitest";
import { purchasingApi } from "../../apps/ops/src/purchasing/purchasing-api.ts";
import { BOOK } from "../../e2e/ops/purchasing-book.ts";
import { contractChecked } from "./contract-fetch.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("is where it was last moved to, the first move there having lost its answer", async () => {
  const seen = new Set<string>();
  let place = "central";
  let isLost = false;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (_url, init) => {
      const key = new Headers(init.headers).get("Idempotency-Key") ?? "";
      if (!seen.has(key)) place = (JSON.parse(init.body as string) as { delivery_place_id: string }).delivery_place_id;
      seen.add(key);
      return isLost ? Promise.reject(new TypeError("Failed to fetch")) : Response.json(BOOK);
    }),
  );
  isLost = true;
  expect((await purchasingApi.moveDelivery("po-1", "gurgaon")).ok).toBe(false);
  isLost = false;
  await purchasingApi.moveDelivery("po-1", "central");
  await purchasingApi.moveDelivery("po-1", "gurgaon");
  expect(place).toBe("gurgaon");
});
