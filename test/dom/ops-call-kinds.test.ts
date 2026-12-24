// Settings · Calls · Kinds of call (apps/ops/src/call-kinds/): what each kind waits for, and one added from the page's
// head. Every name is made up but the five that come ready.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import { AddKind } from "../../apps/ops/src/call-kinds/AddKind.tsx";
import type { KindList } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

type Listed = KindList["kinds"][number];
const kind = (id: string, name: string, changes: Partial<Listed> = {}): Listed => ({
  ...{ id, name, team: "care", retired: false, approved: false, changed: true, missing: [] },
  ...changes,
});
const LIST: KindList = {
  teams: ["growth"],
  kinds: [
    kind("demo_booking", "Demo booking", { team: "growth", approved: true }),
    kind("visit_reminder", "Visit reminder", { approved: true, changed: false }),
    kind("service_due", "Service due", { missing: ["brief", "voice"] }),
    kind("calls_to_us", "Calls to us", { missing: ["opening_hi"] }),
    kind("kind_old", "Festival greeting", { retired: true, missing: ["brief"] }),
  ],
};

let page: HTMLDivElement;
let root: Root;
let sent: unknown[];
beforeEach(() => {
  openDialogsAsJsdomCan();
  sent = [];
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/whoami")) return Promise.reject(new TypeError("not asked here"));
      if (init?.method !== "POST") return Promise.resolve(Response.json(LIST));
      sent.push(JSON.parse(typeof init.body === "string" ? init.body : "{}"));
      const error = { code: "invalid_request", request_id: "r-1", fields: ["name.twice"] };
      return Promise.resolve(Response.json({ error }, { status: 400 }));
    }),
  );
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe("the kinds of call", () => {
  it("each tell their team, whether calls go by them, and the one thing they wait for", async () => {
    act(() => {
      root.render(createElement(KindsScreen));
    });
    await answered();
    const rows = [...page.querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("a, [class*=team], td")].map((each) => each.textContent),
    );
    expect(rows).toEqual([
      ["Demo booking", "Growth", copy.toApprove],
      ["Visit reminder", "Care", ""],
      ["Service due", "Care", copy.toDo.brief],
      ["Calls to us", "Care", copy.toDo.opening_hi],
      ["Festival greeting", "Care", ""],
    ]);
    expect(page.textContent).toContain(copy.status.retired);
    expect(page.querySelector("tbody a")?.getAttribute("href")).toBe("/settings/kinds-of-call/demo_booking");
  });

  it("are added for a team the person manages alone, and a name taken is said at its box", async () => {
    const onAdded = vi.fn();
    act(() => {
      root.render(createElement(AddKind, { list: LIST, onAdded, onCancel: () => undefined }));
    });
    const [team, from] = page.querySelectorAll("select");
    expect([...(team?.options ?? [])].map(({ value }) => value)).toEqual(["growth"]);
    expect(from?.options).toHaveLength(LIST.kinds.length + 1);
    const name = page.querySelector("input");
    act(() => {
      if (name === null) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, " Service due ");
      name.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      page.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    });
    await answered();
    expect(sent).toEqual([{ name: "Service due", team: "growth", copy_from: null }]);
    expect(page.textContent).toContain(copy.errors.twice);
    expect(onAdded).not.toHaveBeenCalled();
  });
});
