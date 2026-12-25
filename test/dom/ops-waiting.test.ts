// A console page whose list is being read (apps/ops/src/lib/PanelWaits.tsx): its title and what narrows it stand from
// the first draw, the filters not yet usable, and as the rows come only they fade in (packages/ui/States.tsx).

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrievancesScreen } from "../../apps/ops/src/grievances/GrievancesScreen.tsx";
import { Roles } from "../../apps/ops/src/roles/Roles.tsx";
import { DeletionsScreen } from "../../apps/ops/src/deletion-requests/DeletionsScreen.tsx";
import { deletions } from "../../apps/ops/src/content.ts";
import { technicianPay } from "../../apps/ops/src/content/technician-pay.ts";
import { TechnicianPay } from "../../apps/ops/src/technician-pay/TechnicianPay.tsx";
import { Panel } from "../../packages/ui/Panel.tsx";
import { PanelLoading } from "../../packages/ui/States.tsx";
import { states } from "../../packages/ui/words.ts";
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
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    for (const screen of [GrievancesScreen, Roles]) {
      act(() => {
        root.render(createElement(screen));
      });
      expect(title(), screen.name).not.toBe("");
      expect(filters()?.hasAttribute("inert"), screen.name).toBe(true);
      expect(page.querySelector("[data-panel] [role=status]")?.textContent, screen.name).toBe(states.loading);
    }
  });

  it("titles technicians' pay by the part asked for", () => {
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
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
    const refused = { error: { code: "not_found", request_id: "request-1" } };
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json(refused, { status: 404 })));
    act(() => {
      root.render(createElement(DeletionsScreen));
    });
    await answered();
    expect(title()).toBe(deletions.title);
    expect(page.querySelector("[data-panel] [role=alert]")?.textContent).toBe(states.failed);
  });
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
