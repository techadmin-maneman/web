// Purchasing's figure of its open claims (apps/ops/src/purchasing/OrderFigures.tsx) opens them before they have come,
// and where they did not: the way to try again is in their list.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { OrderFigures } from "../../apps/ops/src/purchasing/OrderFigures.tsx";
import { purchasing as copy } from "../../apps/ops/src/content/purchasing.ts";
import { showPath } from "../../apps/ops/src/purchasing/order-show.ts";
import type { SupplierClaims } from "../../apps/ops/src/purchasing/types.ts";
import type { Loaded } from "../../packages/ui/useLoad.ts";

it.each<Loaded<SupplierClaims>>([
  { state: "loading" },
  { state: "failed", notFound: false, requestId: null },
  { state: "loaded", value: { claims: [], returns: [], more: false } },
])("opens the claims while they are $state", (claims) => {
  const page = document.createElement("div");
  const root = createRoot(page);
  act(() => {
    root.render(createElement(OrderFigures, { orders: [], claims }));
  });
  expect(page.querySelector(`a[href="${showPath("claims")}"]`)?.textContent).toContain(copy.figures.claims);
  act(() => {
    root.unmount();
  });
});
