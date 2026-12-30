// A console page whose list is being read (apps/ops/src/lib/PanelWaits.tsx): its title and what narrows it stand from
// the first draw, the filters not yet usable, and as the rows come only they fade in (packages/ui/States.tsx).

import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CallRules } from "../../apps/ops/src/call-rules/CallRules.tsx";
import { ToolsScreen } from "../../apps/ops/src/tools/ToolsScreen.tsx";
import { GrievancesScreen } from "../../apps/ops/src/grievances/GrievancesScreen.tsx";
import { Roles } from "../../apps/ops/src/roles/Roles.tsx";
import { PageHead, SUB_WAITS } from "../../apps/ops/src/frame/PageHead.tsx";
import { LedgerScreen } from "../../apps/ops/src/ledger/LedgerScreen.tsx";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import { CountsScreen } from "../../apps/ops/src/counts/CountsScreen.tsx";
import { DiscountCodes } from "../../apps/ops/src/discount-codes/DiscountCodes.tsx";
import { Consumables } from "../../apps/ops/src/items/Consumables.tsx";
import { LibraryScreen } from "../../apps/ops/src/library/LibraryScreen.tsx";
import { JobSheet } from "../../apps/ops/src/settings/JobSheet.tsx";
import { WindowTimes } from "../../apps/ops/src/settings/WindowTimes.tsx";
import { SpendScreen } from "../../apps/ops/src/spend/SpendScreen.tsx";
import { Suppliers } from "../../apps/ops/src/suppliers/Suppliers.tsx";
import { TargetsScreen } from "../../apps/ops/src/targets/TargetsScreen.tsx";
import { TechniciansScreen } from "../../apps/ops/src/technicians/TechniciansScreen.tsx";
import { DeletionsScreen } from "../../apps/ops/src/deletion-requests/DeletionsScreen.tsx";
import { deletions } from "../../apps/ops/src/content/decisions.ts";
import { noShows } from "../../apps/ops/src/content/no-shows.ts";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { TechnicianPay } from "../../apps/ops/src/technician-pay/TechnicianPay.tsx";
import { Panel } from "../../packages/ui/Panel.tsx";
import { PanelLoading } from "../../packages/ui/States.tsx";
import { states } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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
  Reflect.deleteProperty(Element.prototype, "animate");
});

const title = () => page.querySelector("h2")?.textContent;
const filters = () => page.querySelector("[role=search]");

describe("a page whose list is being read", () => {
  it("shows its title and its filters, not yet usable, over the shape of its rows", () => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => new Promise(() => undefined)),
    );
    for (const screen of [
      GrievancesScreen,
      Roles,
      Consumables,
      CountsScreen,
      DiscountCodes,
      JobSheet,
      SpendScreen,
      Suppliers,
      TechniciansScreen,
      ToolsScreen,
    ]) {
      act(() => {
        root.render(createElement(screen));
      });
      expect(title(), screen.name).toMatch(/\S/);
      expect(filters()?.hasAttribute("inert"), screen.name).toBe(true);
      expect(page.querySelector("[data-panel] [role=status]:not(:empty)")?.textContent, screen.name).toBe(
        states.loading,
      );
    }
  });

  it("shows its title where it has no filters", () => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => new Promise(() => undefined)),
    );
    for (const screen of [CallRules, KindsScreen, LibraryScreen, WindowTimes]) {
      act(() => {
        root.render(createElement(screen));
      });
      expect(title(), screen.name).toMatch(/\S/);
      expect(page.querySelector("[data-panel] [role=status]:not(:empty)")?.textContent, screen.name).toBe(
        states.loading,
      );
    }
  });

  it("titles technicians' pay by the part asked for", () => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => new Promise(() => undefined)),
    );
    for (const [part, words] of [
      ["grades", technicianPay.rates],
      ["statements", technicianPay.statement],
    ] as const) {
      act(() => {
        root.render(createElement(TechnicianPay, { part }));
      });
      expect(title()).toBe(words.title);
    }
  });

  // A screen the test above has not left waiting.
  it("keeps the title over why the list did not come", async () => {
    const refused = { error: { code: "not_permitted", request_id: "request-1" } };
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => Promise.resolve(Response.json(refused, { status: 403 }))),
    );
    act(() => {
      root.render(createElement(DeletionsScreen));
    });
    await answered();
    expect(title()).toBe(deletions.title);
    expect(page.querySelector("[data-panel] [role=alert]")?.textContent).toBe(states.failed);
  });
});

describe("the page's head while its list is read", () => {
  const drawInHead = (screen: () => ReactNode) => {
    const actions = document.createElement("div");
    const setSub = vi.fn();
    const nothing = () => undefined;
    const value = {
      setSub,
      setOver: nothing,
      setRecord: nothing,
      setHeading: nothing,
      setRecordHead: nothing,
      actions,
      aside: null,
    };
    act(() => {
      root.render(createElement(PageHead, { value }, createElement(screen)));
    });
    return { actions, setSub };
  };

  it("holds its button's place, not yet usable, and lets it go if the list does not come", async () => {
    let refuse: () => void = () => undefined;
    const held = new Promise<void>((done) => (refuse = done));
    const refused = { error: { code: "not_permitted", request_id: "request-1" } };
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => held.then(() => Response.json(refused, { status: 403 }))),
    );
    const { actions } = drawInHead(LedgerScreen);
    const button = actions.querySelector("button");
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    refuse();
    await answered();
    expect(actions.querySelector("button") === null).toBe(true);
  });

  it("holds the line of figures' place, and the figures' own", () => {
    vi.stubGlobal(
      "fetch",
      contractChecked("ops", () => new Promise(() => undefined)),
    );
    const { setSub } = drawInHead(LedgerScreen);
    expect(setSub).toHaveBeenLastCalledWith(SUB_WAITS);
    expect(page.textContent).toContain(noShows.money.figures.processing);
  });
});

it("keeps the month's and the city's choices as another month's targets are read", async () => {
  const list = {
    month: "2026-12",
    first_month: "2026-11",
    last_month: "2027-01",
    cities: ["Gurgaon", "Delhi"],
    measures: [],
    targets: [],
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (address) =>
      address.includes("month=2027-01") || address.includes("/progress")
        ? new Promise(() => undefined)
        : Response.json(list),
    ),
  );
  act(() => {
    root.render(createElement(TargetsScreen));
  });
  await answered();
  const [month] = page.querySelectorAll("select");
  if (month === undefined) throw new Error("no month to choose");
  act(() => {
    month.value = "2027-01";
    month.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await answered();
  expect(page.querySelector("select") === month).toBe(true);
  expect(month.value).toBe("2027-01");
  expect(title()).toBe("Gurgaon");
  expect(page.querySelector("[data-panel] [role=status]:not(:empty)")?.textContent).toBe(states.loading);
});

it("fades in what a panel holds as it comes, and never its title", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const faded: Element[] = [];
  Reflect.set(Element.prototype, "animate", function (this: Element) {
    faded.push(this);
  });
  const panel = (key: string, held: ReturnType<typeof createElement>) =>
    createElement(Panel, { key, titleId: "list", title: "List", children: held });
  act(() => {
    root.render(panel("waiting", createElement(PanelLoading)));
  });
  vi.setSystemTime(Date.now() + 1000);
  await act(async () => {
    root.render(panel("come", createElement("ul", null)));
    await Promise.resolve();
  });
  expect(faded.map((each) => each.tagName)).toEqual(["UL"]);
});
