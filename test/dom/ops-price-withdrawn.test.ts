// A price to come withdrawn (apps/ops/src/prices/PriceRow.tsx) once a colleague has withdrawn it, or once its day has
// come: why is said in words of its own, and the prices are read again, though none is left to withdraw.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packagesCopy as packages } from "../../apps/ops/src/content/packages.ts";
import { PriceRow } from "../../apps/ops/src/prices/PriceRow.tsx";
import type { Price } from "../../apps/ops/src/api.ts";
import { contractChecked } from "./contract-fetch.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const price = (valid_from: string, amount: number, in_force: boolean): Price => ({
  item: "consultation",
  tier: "standard",
  amount,
  amount_ex_gst: Math.round(amount / 1.18),
  gst_percent: 18,
  valid_from,
  in_force,
});
const NOW = price("2026-08-01", 100_000, true);
const TO_COME = price("2026-10-01", 120_000, false);

let page: HTMLDivElement;
let root: Root;

drawMessages();

beforeEach(() => {
  vi.setSystemTime(new Date("2026-09-21T06:00:00.000Z"));
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a price to come that can no longer be withdrawn", () => {
  it.each([
    ["withdrawn already", 404, { code: "not_found" }, packages.price.notWithdrawn.not_found],
    ["in force now", 400, { code: "invalid_request", fields: ["valid_from"] }, packages.price.notWithdrawn.valid_from],
  ])("says it is %s, and reads the prices again", async (_why, status, error, words) => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", (_url, init) =>
        init.method === "POST"
          ? Response.json({ error: { ...error, request_id: "r-1" } }, { status })
          : Response.json({ prices: [NOW], today: "2026-09-21", max_amount: 100_000_000, max_gst_percent: 28 }),
      ),
    );
    let reads = 0;
    const draw = (prices: readonly Price[]) => {
      root.render(
        createElement(PriceRow, {
          label: "Price",
          item: "consultation",
          tier: "standard",
          prices,
          today: "2026-09-21",
          mayChange: true,
          unpriced: "Not set",
          onSaved: () => {
            reads += 1;
            draw([NOW]);
            return Promise.resolve();
          },
        }),
      );
    };
    act(() => {
      draw([TO_COME, NOW]);
    });
    const withdraw = () =>
      page.querySelector<HTMLButtonElement>(`[aria-label^="${packages.price.withdraw} the price"]`);
    await act(async () => {
      withdraw()?.click();
      await answered();
    });
    expect(reads).toBe(1);
    expect(withdraw()).toBeNull();
    const said = document.querySelector('[data-messages] [role="alert"]')?.textContent ?? "";
    expect(plain(said)).toMatch(/^Rs\. 1,200 .* from Thu 1 Oct/);
    expect(said.endsWith(`: ${words}`)).toBe(true);
    // Another press would be refused for the same reason.
    expect(document.querySelector("[data-messages] button")).toBeNull();
  });
});
