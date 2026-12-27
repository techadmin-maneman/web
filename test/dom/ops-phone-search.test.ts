// The console's search on a phone (apps/ops/src/frame/Search.tsx): its box has the keyboard within the press that opens
// it, once its file has come. An iPhone shows its keyboard for no box that takes the focus after the press is over.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { shell } from "../../apps/ops/src/content.ts";
import { PhoneSearch } from "../../apps/ops/src/frame/Search.tsx";
import { preloadScreens } from "../../packages/ui/lazyScreen.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(createElement(PhoneSearch));
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

it("gives its box the keyboard before the press that opens it is over", async () => {
  await preloadScreens();
  act(() => {
    page.querySelector<HTMLButtonElement>(`button[aria-label="${shell.search}"]`)?.click();
  });
  expect(document.activeElement?.closest("dialog")).not.toBeNull();
  expect(document.activeElement?.getAttribute("role")).toBe("combobox");
});
