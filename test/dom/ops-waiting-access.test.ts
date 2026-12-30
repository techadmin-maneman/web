// A page before whoami has said who is signed in, when access is still everything: it is named, and draws no button that
// may be taken away again. Whoami is asked once in a file's life, so these stand apart from ./ops-waiting.test.ts.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { quality } from "../../apps/ops/src/content/quality.ts";
import { stockLabels } from "../../apps/ops/src/content/stock-labels.ts";
import { stock } from "../../apps/ops/src/content/stock.ts";
import { supplyPlan } from "../../apps/ops/src/content/supply-plan.ts";
import { today } from "../../apps/ops/src/content/today.ts";
import { tools } from "../../apps/ops/src/content/tools.ts";
import { PageHead, SUB_WAITS } from "../../apps/ops/src/frame/PageHead.tsx";
import { QualityScreen } from "../../apps/ops/src/quality/QualityScreen.tsx";
import { StockScreen } from "../../apps/ops/src/stock/StockScreen.tsx";
import { SupplyPlanScreen } from "../../apps/ops/src/supply-plan/SupplyPlanScreen.tsx";
import { TodayScreen } from "../../apps/ops/src/today/TodayScreen.tsx";
import { ToolsScreen } from "../../apps/ops/src/tools/ToolsScreen.tsx";
import { states } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

/** A page's figures, each by what its tile says. */
const figuresOf = (drawn: { readonly page: HTMLElement } | undefined) =>
  [...(drawn?.page.querySelectorAll('[class*="stripRow"] > *') ?? [])].map((tile) => tile.textContent);

it("draws the head's buttons once whoami has said who may use them, and never before", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  let say: () => void = () => undefined;
  const said = new Promise<void>((done) => (say = done));
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (address) =>
      address.endsWith("/api/whoami")
        ? said.then(() => Response.json({ error: { code: "unavailable", request_id: "r" } }, { status: 503 }))
        : new Promise(() => undefined),
    ),
  );
  const drawn = [
    createElement(ToolsScreen),
    createElement(StockScreen, { view: "labels" }),
    createElement(SupplyPlanScreen),
    createElement(QualityScreen),
    createElement(TodayScreen),
  ].map((screen) => {
    const page = document.createElement("div");
    const actions = document.createElement("div");
    document.body.append(page, actions);
    const [setSub, setOver, setRecord, setHeading, setRecordHead] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const value = { setSub, setOver, setRecord, setHeading, setRecordHead, actions, aside: null };
    const root = createRoot(page);
    act(() => {
      root.render(createElement(PageHead, { value }, screen));
    });
    const titled = () => page.querySelector("h2")?.textContent;
    const buttons = () => [...actions.querySelectorAll("button")];
    const views = () => [...page.querySelectorAll<HTMLButtonElement>("[role=radio]")].map(({ disabled }) => disabled);
    return { page, root, setSub, titled, buttons, views };
  });
  const [ofTools, ofStock, ofPlan, ofQuality, ofToday] = drawn;
  await answered();
  expect(drawn.map(({ buttons }) => buttons().length)).toEqual([0, 0, 0, 0, 0]);
  expect(ofPlan?.setSub).toHaveBeenLastCalledWith(SUB_WAITS);
  expect(ofPlan?.views()).toEqual([true, true, true]);
  expect(ofPlan?.titled()).toBe(supplyPlan.toApprove);
  expect(ofPlan?.page.querySelector("[role=search][inert] input[type=search]")).not.toBeNull();
  expect(ofTools?.titled()).toBe(tools.title);
  expect(ofTools?.setSub).toHaveBeenLastCalledWith(SUB_WAITS);
  // Labels may turn out to be another's to open, so the panel does not say so yet.
  expect(ofStock?.titled()).toBe(stock.title);
  // The risk may turn out not to be theirs, so Quality names no figure and no view.
  expect(ofQuality?.views()).toEqual([]);
  expect(ofQuality?.page.textContent).not.toContain(quality.risk);
  // Whose home it is is not known: four figures not named, and what needs the person.
  expect(ofToday?.titled()).toBe(today.needs);
  expect(figuresOf(ofToday)).toEqual(Array.from({ length: 4 }, () => `\u00a0${states.loading}`));

  say();
  await answered();
  expect(ofTools?.buttons().map((button) => button.textContent)).toEqual([tools.add.title]);
  expect(ofStock?.buttons().map((button) => button.textContent)).toEqual([stock.upload.title, stock.record.title]);
  expect(ofStock?.titled()).toBe(stockLabels.title);
  expect(ofPlan?.buttons().map((button) => button.textContent)).toEqual([supplyPlan.draft]);
  expect(ofQuality?.buttons().map((button) => button.textContent)).toEqual([quality.raise]);
  expect(ofQuality?.views()).toEqual([true, true, true]);
  expect(ofQuality?.titled()).toBe(quality.risk);
  // Not usable yet: no figure opens its list.
  expect(ofQuality?.page.querySelectorAll("button:not([role=radio])")).toHaveLength(0);
  // Whoami did not come, so no home is known: the page says so in its panel, and draws no figure.
  expect(ofToday?.titled()).toBe(today.needs);
  expect(ofToday?.page.querySelector("[data-panel] [role=alert]")?.textContent).toBe(states.failed);
  expect(figuresOf(ofToday)).toEqual([]);
  for (const button of drawn.flatMap(({ buttons }) => buttons()))
    expect(button.getAttribute("aria-disabled")).toBe("true");
  act(() => {
    for (const { root } of drawn) root.unmount();
  });
  vi.unstubAllGlobals();
});
