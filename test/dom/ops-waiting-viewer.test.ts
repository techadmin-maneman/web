// Pages whose own reads answer before whoami does, for someone who may only look: nothing is drawn that is then taken
// away. Whoami is asked once in a file's life, so this stands apart from ./ops-waiting-access.test.ts.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CallRules } from "../../apps/ops/src/call-rules/CallRules.tsx";
import { PageHead } from "../../apps/ops/src/frame/PageHead.tsx";
import { StockScreen } from "../../apps/ops/src/stock/StockScreen.tsx";
import { SupplyPlanScreen } from "../../apps/ops/src/supply-plan/SupplyPlanScreen.tsx";
import { ToolsScreen } from "../../apps/ops/src/tools/ToolsScreen.tsx";
import { TOOLS } from "../../e2e/ops/fixtures/kits.ts";
import { STOCK } from "../../e2e/ops/fixtures/stock.ts";
import { CALL_RULES } from "../../src/policy/call-rules.ts";
import { ROUTE_NEEDS } from "../../src/policy/console-routes.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const LOOKS_ONLY = {
  signed_in_as: "meera@maneman.in",
  sign_out: null,
  staff: {
    enforced: true,
    listed: true,
    roles: [],
    may_call: Object.keys(ROUTE_NEEDS).filter((call) => call.startsWith("GET ")),
  },
  cities: ["Gurgaon", "Delhi"],
  every_city: true,
};
const READS: Readonly<Record<string, unknown>> = {
  "/api/tools": TOOLS,
  "/api/stock": STOCK,
  "/api/supply-plan": { lines: [], past_horizon: [], forecast_days: 56 },
  "/api/demand-events": { events: [], cities: ["Gurgaon", "Delhi"] },
  "/api/call-rules": { rules: CALL_RULES, care_hours: { opens: 540, closes: 1260 }, mine: false },
};

it("draws no button from a page's own read that whoami then takes away", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  let say: () => void = () => undefined;
  const said = new Promise<void>((done) => (say = done));
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (address) => {
      const { pathname } = new URL(address, "https://ops.maneman.test");
      if (pathname === "/api/whoami") return said.then(() => Response.json(LOOKS_ONLY));
      const read = READS[pathname];
      return read === undefined ? new Promise(() => undefined) : Response.json(read);
    }),
  );
  const screens = [
    createElement(ToolsScreen),
    createElement(StockScreen, { view: "on-hand" }),
    createElement(SupplyPlanScreen),
    createElement(CallRules),
  ];
  const drawn = screens.map((screen) => {
    const page = document.createElement("div");
    const actions = document.createElement("div");
    document.body.append(page, actions);
    const [setSub, setOver, setRecord, setHeading, setRecordHead] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const value = { setSub, setOver, setRecord, setHeading, setRecordHead, actions, aside: null };
    const root = createRoot(page);
    act(() => {
      root.render(createElement(PageHead, { value }, screen));
    });
    return { page, root, buttons: () => actions.querySelectorAll("button").length };
  });
  await answered();
  expect(drawn.map(({ buttons }) => buttons())).toEqual([0, 0, 0, 0]);
  const before = drawn.map(({ page }) => page.textContent);
  say();
  await answered();
  expect(drawn.map(({ buttons }) => buttons())).toEqual([0, 0, 0, 0]);
  // Each held its figures until then, and has them now.
  for (const [at, { page }] of drawn.entries()) expect(page.textContent).not.toBe(before[at]);
  act(() => {
    for (const { root } of drawn) root.unmount();
  });
  vi.unstubAllGlobals();
});
