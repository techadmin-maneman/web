// A task written by hand (apps/ops/src/tasks/NewTask.tsx): its button stays live, and pressed with a box still empty it
// marks the box and sends nothing. Every city and word is made up.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { tasks } from "../../apps/ops/src/content.ts";
import { NewTask } from "../../apps/ops/src/tasks/NewTask.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const copy = tasks.write;

it("marks what is missing and sends nothing until it is there", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  const sent: unknown[] = [];
  const refusal = { error: { code: "internal_error", request_id: "r", fields: [] } };
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (_url, init) => {
      sent.push(JSON.parse(init.body as string));
      return Response.json(refusal, { status: 500 });
    }),
  );
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    page.remove();
    vi.unstubAllGlobals();
  });
  const props = { department: "ops", city: null, cities: ["Gurgaon", "Delhi"], mayFind: false, me: null, staff: [] };
  const element = createElement(NewTask, {
    ...props,
    onAdded: vi.fn(),
    onDismiss: vi.fn(),
  } as unknown as Parameters<typeof NewTask>[0]);
  act(() => {
    root.render(element);
  });
  const said = () => document.querySelector("dialog")?.textContent ?? "";
  const press = async () => {
    const add = [...document.querySelectorAll("button")].find((each) => each.textContent === copy.add);
    expect(add?.disabled).toBe(false);
    act(() => {
      add?.click();
    });
    await answered();
  };
  const fill = (box: Element | null | undefined, value: string, event: string) => {
    if (!box) throw new Error("no box to fill");
    act(() => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box) as object, "value")?.set?.call(box, value);
      box.dispatchEvent(new Event(event, { bubbles: true }));
    });
  };

  await press();
  expect(sent).toEqual([]);
  expect(said()).toContain(copy.errors.what);
  expect(said()).toContain(copy.errors.city);
  expect(document.activeElement).toBe(document.querySelector('input[maxlength="200"]'));

  fill(document.querySelector('input[maxlength="200"]'), "Check the kit count", "input");
  expect(said()).not.toContain(copy.errors.what);
  await press();
  expect(sent).toEqual([]);

  const city = [...document.querySelectorAll("select")].find((each) => each.textContent.includes("Gurgaon"));
  fill(city, "Gurgaon", "change");
  await press();
  expect(sent).toMatchObject([{ what: "Check the kit count", city: "Gurgaon" }]);
});
