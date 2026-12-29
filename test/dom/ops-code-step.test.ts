// A discount code's terms changed (apps/ops/src/discount-codes/CodeRecord.tsx): in a step of its drawer, its record kept
// beneath. The code is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { DiscountCode } from "../../apps/ops/src/api.ts";
import { WHOLE_NUMBER } from "../../apps/ops/src/content/common.ts";
import { settings } from "../../apps/ops/src/content/settings.ts";
import { CodeRecord } from "../../apps/ops/src/discount-codes/CodeRecord.tsx";
import { discountCodesApi } from "../../apps/ops/src/discount-codes/discount-codes-api.ts";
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

it("opens its terms in a step named for them, Back shows the record, and a cap that is no figure is not sent", () => {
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
  press(DISMISS.back);
  expect(part()?.querySelector("h2")?.textContent).toBe(CODE.code);

  press(copy.change);
  // A cap that is no figure is said to be none, and nothing is sent: it would go as no cap at all.
  const label = [...(part()?.querySelectorAll("label") ?? [])].find((each) => each.textContent === copy.cap);
  const cap = document.getElementById(label?.htmlFor ?? "");
  const sends = vi.spyOn(discountCodesApi, "changeDiscountCode").mockReturnValue(new Promise(() => undefined));
  const type = (words: string) => {
    act(() => {
      Reflect.set(HTMLInputElement.prototype, "value", words, cap);
      cap?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  type("5oo");
  press(copy.save);
  expect(part()?.textContent).toContain(WHOLE_NUMBER);
  expect(sends).not.toHaveBeenCalled();
  act(() => {
    root.unmount();
  });
});
