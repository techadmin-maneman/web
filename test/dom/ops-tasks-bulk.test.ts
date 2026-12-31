// Several tasks chosen on the board and changed together (apps/ops/src/tasks/BulkActions.tsx): closed from the right
// drawer with one reason, and what is said and stays chosen where some were not. Every name is made up.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Task } from "../../apps/ops/src/api.ts";
import { tasks } from "../../apps/ops/src/content.ts";
import { BulkActions } from "../../apps/ops/src/tasks/BulkActions.tsx";
import { tasksApi } from "../../apps/ops/src/tasks/tasks-api.ts";
import type { Row } from "../../apps/ops/src/tasks/task-views.ts";
import { PageRefresh } from "../../packages/ui/refresh.ts";
import { DISMISS, LEAVING } from "../../packages/ui/words.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { drawMessages } from "./draw-messages.ts";
import { answered } from "./render-hook.ts";

const ANIL = "anil@maneman.in";
const PRIYA = "priya@maneman.in";
const rows = ["one", "two"].map((id): Row => {
  const task = { id, facts: { group: "partial_visit" }, owner: PRIYA } as unknown as Task;
  return { group: "partial_visit", task, owner: PRIYA };
});
const refused = (code: string) => ({ ok: false, status: 409, code, fields: [], moved: null, requestId: null }) as never;
const done = (body: unknown = null) => ({ ok: true, status: 200, body, cached: false }) as never;

let page: HTMLElement;
let root: Root;
const [onClear, onKeep, refresh] = [vi.fn(), vi.fn(), vi.fn()];
drawMessages();

const drawer = () => document.querySelector("dialog");
const press = async (words: string, within: ParentNode | null = page) => {
  const button = [...(within?.querySelectorAll("button") ?? [])].find((each) => each.textContent === words);
  if (button === undefined) throw new Error(`no button ${words}`);
  await act(async () => {
    button.click();
    await answered();
  });
};
const type = (words: string) => {
  const box = drawer()?.querySelector("textarea");
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, words);
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  const actingOn = (row: Row) => ({
    ...{ me: ANIL, staff: [ANIL], mayOwn: true, closable: true, snoozable: true, owner: row.owner },
    ...{ asked: { stands: null, onStands: vi.fn() }, onOwner: vi.fn(), onClosed: vi.fn() },
  });
  act(() => {
    root.render(
      createElement(PageRefresh, { value: refresh }, createElement(BulkActions, { rows, actingOn, onClear, onKeep })),
    );
  });
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("closes them for one reason, asked for in the drawer; the one refused alone stays chosen", async () => {
  const closes = vi
    .spyOn(tasksApi, "closeTask")
    .mockResolvedValueOnce(done())
    .mockResolvedValueOnce(refused("not_permitted"));
  await press(tasks.close.open);
  await press(tasks.bulk.close(2), drawer());
  expect(closes).not.toHaveBeenCalled();
  expect(drawer()?.querySelector("textarea")?.getAttribute("aria-invalid")).toBe("true");
  type(" Moved away. ");
  await press(tasks.bulk.close(2), drawer());
  expect(closes.mock.calls.map(([, id, sent]) => [id, sent])).toEqual([
    ["one", { reason: "Moved away." }],
    ["two", { reason: "Moved away." }],
  ]);
  expect(drawer()).toBeNull();
  expect(onKeep).toHaveBeenCalledExactlyOnceWith([expect.stringContaining("two")]);
});

it("stays in the drawer with why and the reason where none was closed, and closes them on the next press", async () => {
  const closes = vi.spyOn(tasksApi, "closeTask").mockResolvedValue(refused("offline"));
  await press(tasks.close.open);
  type("Moved away.");
  await press(tasks.bulk.close(2), drawer());
  expect(drawer()?.textContent).toContain(tasks.close.errors.offline);
  expect(drawer()?.querySelector("textarea")?.value).toBe("Moved away.");
  expect([onClear.mock.calls, onKeep.mock.calls]).toEqual([[], []]);
  closes.mockResolvedValue(done());
  await press(tasks.bulk.close(2), drawer());
  expect(drawer()).toBeNull();
  expect(onClear).toHaveBeenCalledOnce();
});

it("left, closes nothing and lets none go", async () => {
  await press(tasks.close.open);
  await press(DISMISS.cancel, drawer());
  expect(drawer()).toBeNull();
  expect([onClear.mock.calls, onKeep.mock.calls]).toEqual([[], []]);
});

it("asks before a reason typed is lost, and keeps it where they stay", async () => {
  await press(tasks.close.open);
  expect(document.activeElement).toBe(drawer()?.querySelector("textarea"));
  type("Moved away.");
  await press(DISMISS.cancel, drawer());
  await press(LEAVING.no, drawer());
  expect(drawer()?.querySelector("textarea")?.value).toBe("Moved away.");
  await press(DISMISS.cancel, drawer());
  await press(LEAVING.yes, drawer());
  expect(drawer()).toBeNull();
});

it("says first that one was changed by someone else, whatever another was refused for, and reads the page again", async () => {
  const sets = vi
    .spyOn(tasksApi, "setTaskOwner")
    .mockResolvedValueOnce(refused("not_permitted"))
    .mockResolvedValueOnce(refused("superseded"));
  await press(tasks.bulk.take(2));
  expect(sets.mock.calls.map((sent) => sent.slice(2))).toEqual([
    [ANIL, PRIYA],
    [ANIL, PRIYA],
  ]);
  expect(refresh).toHaveBeenCalledExactlyOnceWith(tasks.bulk.partly(0, 2, tasks.owner.errors.superseded));
});
