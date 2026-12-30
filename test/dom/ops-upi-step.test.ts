// A client's UPI payment recorded from its task (apps/ops/src/tasks/UpiPaymentAction.tsx): a step of the task's own
// drawer, saying whose it is and how much. Every name and amount is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Task } from "../../apps/ops/src/api.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { tasksApi } from "../../apps/ops/src/tasks/tasks-api.ts";
import { UpiPaymentAction } from "../../apps/ops/src/tasks/UpiPaymentAction.tsx";
import { askRecorded } from "../../apps/ops/src/content/common.ts";
import { Drawer } from "../../packages/ui/Drawer.tsx";
import { QuestionPlace } from "../../packages/ui/question-place.ts";
import { QuestionDrawer } from "../../packages/ui/QuestionDrawer.tsx";
import { DISMISS } from "../../packages/ui/words.ts";
import { rupees } from "../../packages/web-kit/money.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

vi.mock("../../apps/ops/src/lib/access.ts", () => ({ useAccess: () => ({ mayCall: () => true }) }));
openDialogsAsJsdomCan();

const copy = tasks.upi;
const ID = "96000000-0000-4000-8000-000000000072";
const TASK = "Payment to record";
const DUE = { id: ID, facts: { group: "upi_due", kind: "service", amount: 200_000 } } as unknown as Task;
const recorded = vi.fn();

let page: HTMLElement;
let root: Root;
const part = () => document.querySelector<HTMLElement>("[data-drawer-part]:not([hidden])");
const press = async (name: string) => {
  const at = [...(part()?.querySelectorAll("button") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name && each.closest("[hidden]") === null,
  );
  if (at === undefined) throw new Error(`no ${name}`);
  await act(async () => {
    at.click();
    await Promise.resolve();
  });
};

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  recorded.mockClear();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(
        QuestionPlace,
        { value: QuestionDrawer },
        createElement(Drawer, {
          title: TASK,
          onClose: () => undefined,
          children: createElement(UpiPaymentAction, { task: DUE, subject: "Manoj Iyer", onRecorded: recorded }),
        }),
      ),
    );
  });
  await press(`${copy.open} · Manoj Iyer`);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
});

it("is a step of the task's drawer, saying whose payment it is and how much, and Back shows the task", async () => {
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  expect(part()?.querySelector("h2")?.textContent).toBe(copy.title);
  const said = part()?.textContent.replaceAll("\u00a0", " ");
  expect(said).toContain("Manoj Iyer");
  expect(said).toContain(rupees(200_000));
  await press(DISMISS.back);
  expect(part()?.querySelector("h2")?.textContent).toBe(TASK);
});

it("sends the reference typed, and only once there is one", async () => {
  const sends = vi
    .spyOn(tasksApi, "recordUpiPayment")
    .mockResolvedValue({ ok: true, status: 200, body: {}, cached: false } as never);
  await press(copy.record);
  expect(sends).not.toHaveBeenCalled();
  const box = part()?.querySelector("input");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, " 412345678901 ");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(copy.record);
  const asked = askRecorded(rupees(200_000), "from", "Manoj Iyer");
  expect(part()?.textContent).toContain(asked.title);
  await press(DISMISS.cancel);
  expect(part()?.querySelector("input")?.value).toBe(" 412345678901 ");
  await press(copy.record);
  expect(sends).not.toHaveBeenCalled();
  await press(asked.yes);
  expect(sends).toHaveBeenCalledExactlyOnceWith(ID, "412345678901");
  expect(recorded).toHaveBeenCalledOnce();
});
