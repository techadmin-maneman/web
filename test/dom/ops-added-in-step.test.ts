// A role copied (apps/ops/src/roles/Roles.tsx) and a hair patch added (apps/ops/src/packages/PackagesScreen.tsx): each in a
// step of the drawer it was asked for in, whose record stands beneath and comes back on Back. The names are made up.

import { act, createElement, type FunctionComponent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { packagesCopy } from "../../apps/ops/src/content/packages.ts";
import { roles } from "../../apps/ops/src/content/roles.ts";
import { PackagesScreen } from "../../apps/ops/src/packages/PackagesScreen.tsx";
import { Roles } from "../../apps/ops/src/roles/Roles.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { PACKAGES } from "../../e2e/ops/fixtures/settings.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({
  useAccess: () => ({ mayCall: () => true, reaches: () => true }),
  useRunsAccess: () => true,
}));
openDialogsAsJsdomCan();

const FINANCE = { key: "finance", name: "Finance", levels: { money: "act" } };
const READS: Readonly<Record<string, unknown>> = {
  "/api/roles": { built_in: [FINANCE], custom: [], held: [] },
  "/api/packages": PACKAGES,
  "/api/standard-costs": { products: [] },
};
const PATCH = packagesCopy.hairSystems;
const NATURAL = PACKAGES.packages[0]?.name ?? "";

let page: HTMLElement;
let root: Root;
const part = () => document.querySelector<HTMLElement>("[data-drawer-part]:not([hidden])");
const title = () => part()?.querySelector("h2")?.textContent;
const press = async (name: string) => {
  const found = [...(part() ?? page).querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name,
  );
  if (found === undefined) throw new Error(`no ${name}`);
  await act(async () => {
    found.click();
    await answered();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url) => Response.json(READS[url])),
  );
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

it.each<readonly [string, FunctionComponent, string, string, string, string]>([
  ["a role is copied", Roles, roles.open(FINANCE.name), FINANCE.name, roles.copy, roles.addTitle],
  ["a hair patch is added", PackagesScreen, packagesCopy.open(NATURAL), NATURAL, PATCH.add, PATCH.addTitle],
])("%s in a step over its record, and Back shows the record", async (_name, screen, row, record, begin, step) => {
  await act(async () => {
    root.render(createElement(screen));
    await answered();
  });
  await press(row);
  expect(title()).toBe(record);
  await press(begin);
  expect(title()).toBe(step);
  expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
  await press(DISMISS.back);
  expect(title()).toBe(record);
});
