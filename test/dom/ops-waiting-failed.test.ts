// The console's pages drawn before their figures, whose reads then do not come: each still says what it is, and why there
// is nothing in it, once. Whoami is asked once in a file's life and answers here, so these stand apart from
// ./ops-waiting-access.test.ts.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CallRules } from "../../apps/ops/src/call-rules/CallRules.tsx";
import { tasks } from "../../apps/ops/src/content.ts";
import { callRules } from "../../apps/ops/src/content/call-rules.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { today } from "../../apps/ops/src/content/today.ts";
import { tools } from "../../apps/ops/src/content/tools.ts";
import { QualityScreen } from "../../apps/ops/src/quality/QualityScreen.tsx";
import { StockScreen } from "../../apps/ops/src/stock/StockScreen.tsx";
import { SupplyPlanScreen } from "../../apps/ops/src/supply-plan/SupplyPlanScreen.tsx";
import { TodayScreen } from "../../apps/ops/src/today/TodayScreen.tsx";
import { ToolsScreen } from "../../apps/ops/src/tools/ToolsScreen.tsx";
import { states } from "../../packages/ui/words.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const WHOAMI = {
  signed_in_as: "meera@maneman.in",
  sign_out: null,
  staff: { enforced: false, listed: true, roles: [], may_call: Object.keys(ROUTE_NEEDS) },
  cities: ["Gurgaon", "Delhi"],
  every_city: true,
};
const NONE_OPEN = {
  overdue: 0,
  truncated: false,
  low_stock_places: 2,
  stock_to_send: 0,
  snoozed: [],
  lapsed: 0,
  groups: [],
  staff: [],
};

let page: HTMLElement;
let root: Root;
/** The task board's answer; null, it does not come. */
let board: typeof NONE_OPEN | null;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  board = null;
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (address) => {
      const { pathname } = new URL(address, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return Response.json(WHOAMI);
      if (pathname === "/api/tasks" && board !== null) return Response.json(board);
      return Response.json({ error: { code: "unavailable", request_id: "request-1" } }, { status: 503 });
    }),
  );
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
});

const title = () => page.querySelector("h2")?.textContent;
const refusals = () => [...page.querySelectorAll("[role=alert]")].map((each) => each.textContent);
const tile = (label: string) =>
  [...page.querySelectorAll("a")].find((each) => each.textContent.startsWith(label))?.textContent;

it("keeps each page's panel, by its title, over why nothing came", async () => {
  for (const [screen, titled] of [
    [createElement(ToolsScreen), tools.title],
    [createElement(StockScreen, { view: "movements" }), stock.movements.title],
    [createElement(CallRules), callRules.title],
    [createElement(TodayScreen), today.needs],
    // Three reads and two: one line for the page, not one each.
    [createElement(QualityScreen), undefined],
    [createElement(SupplyPlanScreen), undefined],
  ] as const) {
    act(() => {
      root.render(screen);
    });
    await answered();
    await answered();
    expect(title(), titled).toBe(titled);
    expect(refusals(), titled).toEqual([states.failed]);
  }
});

it("draws none of Today's figures that did not come, and each as the board is read again", async () => {
  act(() => {
    root.render(createElement(TodayScreen));
  });
  await answered();
  await answered();
  expect(page.querySelectorAll("[class*=stripRow]")).toHaveLength(0);
  board = NONE_OPEN;
  act(() => {
    [...page.querySelectorAll("button")].find((each) => each.textContent === states.retry)?.click();
  });
  await answered();
  expect(refusals()).toEqual([]);
  expect(tile(today.tiles.lowStock)).toContain("2");
  expect(page.textContent).toContain(today.none);
  expect(page.textContent).toContain(tasks.openCount(0));
});
