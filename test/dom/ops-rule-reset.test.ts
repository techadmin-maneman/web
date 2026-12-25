// A rule's Reset that was refused (apps/ops/src/settings/Rules.tsx) is not offered again once the rule has been changed in
// its own row: tried then, it would put back the standard over the figure just saved.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { Rules } from "../../apps/ops/src/settings/Rules.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const RULE = {
  ...{ name: "checkin_radius_m", kind: "number", title: "Check-in radius", note: "How close.", unit: "metres" },
  ...{ min: 50, max: 1000, keys: null, bounds: null, value: 300, default: 200 },
  ...{ set_by: "ops@maneman.in", set_at: "2027-09-16T07:30:00.000Z" },
};
const GROUPS = (Object.keys(settings.rules.groups) as (keyof typeof settings.rules.groups)[]).filter(
  (group) => !["purchasing", "console"].includes(group),
);
const refusedBy = (status: number, code: string) => Response.json({ error: { code, request_id: "r" } }, { status });

drawMessages();

let page: HTMLDivElement;
let root: Root;

const alert = () => document.querySelector("[data-messages] [role=alert]");
const press = async (name: string) => {
  await act(async () => {
    [...document.querySelectorAll("button")]
      .find((each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name)
      ?.click();
    await answered();
  });
};

beforeEach(() => {
  openDialogsAsJsdomCan();
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if (new URL(url, "https://ops.maneman.test").pathname === "/api/whoami")
        return Promise.resolve(refusedBy(500, "internal_error"));
      if (init?.method !== "POST") return Promise.resolve(Response.json({ settings: [RULE] }));
      const { value } = JSON.parse(init.body as string) as { value: number | null };
      return Promise.resolve(value === null ? refusedBy(503, "unavailable") : Response.json({ ...RULE, value }));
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

it("goes once the rule is changed in its row", async () => {
  act(() => {
    root.render(createElement(Rules, { groups: GROUPS }));
  });
  await act(() => answered());
  await press(settings.rules.resetLabel(RULE.title));
  expect(alert()?.textContent).toContain(RULE.title);
  await press(`${EDITING.change} ${RULE.title}`);
  const box = document.querySelector<HTMLInputElement>("form input");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "400");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(EDITING.save);
  expect(page.textContent).toContain("400");
  expect(alert() === null).toBe(true);
});
