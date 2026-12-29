// A discount code's terms changed (apps/ops/src/discount-codes/CodeRecord.tsx): in a step of its drawer, its record kept
// beneath. The code is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { DiscountCode } from "../../apps/ops/src/api.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { CodeRecord } from "../../apps/ops/src/discount-codes/CodeRecord.tsx";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
openDialogsAsJsdomCan();

const copy = settings.discountCodes;
const CODE = {
  ...{ id: "c1", code: "MADEUP10", kind: "percent", value: 10, cap: null, covers: ["service"], expires_on: null },
  ...{ max_uses: null, once_per_client: true, uses: 0, clients: 0, given: 0, paid: 0, switched_off: null },
  deletable: true,
} as unknown as DiscountCode;

it("opens its terms in a step named for them, and Back shows the record", () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const part = () => document.querySelector("[data-drawer-part]:not([hidden])");
  const press = (name: string) => {
    act(() => {
      [...(part()?.querySelectorAll("button") ?? [])]
        .find((each) => (each.getAttribute("aria-label") ?? each.textContent) === name)
        ?.click();
    });
  };
  const reads = { discount: "10%", covers: "", ends: "", uses: "", lastUsed: "", offOn: "" };
  const record = createElement(CodeRecord, { code: CODE, reads, today: "2027-09-16", onDone: () => Promise.resolve() });
  act(() => {
    root.render(createElement(Drawer, { title: CODE.code, onClose: () => undefined, children: record }));
  });
  press(copy.change);
  expect(part()?.querySelector("h2")?.textContent).toBe(copy.changeTitle(CODE.code));
  expect(document.querySelector("[data-drawer-part][hidden]")?.textContent).toContain("10%");
  // A cap that is no number would be sent as none, a code with no limit: a number box can hold no such thing.
  const label = [...(part()?.querySelectorAll("label") ?? [])].find((each) => each.textContent === copy.cap);
  expect(document.getElementById(label?.htmlFor ?? "")?.getAttribute("type")).toBe("number");
  press(DISMISS.back);
  expect(part()?.querySelector("h2")?.textContent).toBe(CODE.code);
  act(() => {
    root.unmount();
  });
});
