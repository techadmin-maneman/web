// A page before whoami has said who is signed in, when access is still everything: it is named, and draws no button that
// may be taken away again. Whoami is asked once in a file's life, so these stand apart from ./ops-waiting.test.ts.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { tools } from "../../apps/ops/src/content/tools.ts";
import { PageHead, SUB_WAITS } from "../../apps/ops/src/frame/PageHead.tsx";
import { ToolsScreen } from "../../apps/ops/src/tools/ToolsScreen.tsx";
import { contractChecked } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

it("draws Tools' button once whoami has said who may use it, and never before", async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  let say: () => void = () => undefined;
  const said = new Promise<void>((done) => (say = done));
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (address) =>
      address.endsWith("/api/whoami")
        ? said.then(() => Response.json({ error: { code: "unavailable", request_id: "r" } }, { status: 503 }))
        : new Promise(() => undefined),
    ),
  );
  const page = document.createElement("div");
  const actions = document.createElement("div");
  document.body.append(page, actions);
  const root = createRoot(page);
  const [setSub, setOver, setRecord, setHeading, setRecordHead] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
  const value = { setSub, setOver, setRecord, setHeading, setRecordHead, actions, aside: null };
  act(() => {
    root.render(createElement(PageHead, { value }, createElement(ToolsScreen)));
  });
  await answered();
  expect(page.querySelector("h2")?.textContent).toBe(tools.title);
  expect(actions.querySelector("button") === null).toBe(true);
  expect(setSub).toHaveBeenLastCalledWith(SUB_WAITS);

  say();
  await answered();
  const button = actions.querySelector("button");
  expect(button?.textContent).toContain(tools.add.title);
  expect(button?.getAttribute("aria-disabled")).toBe("true");
  act(() => {
    root.unmount();
  });
  vi.unstubAllGlobals();
});
