// Settings · Calls · Kinds of call (apps/ops/src/call-kinds/): what each kind waits for, and one added from the page's
// head. Every name is made up but the five that come ready.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KindPage } from "../../apps/ops/src/call-kinds/KindScreen.tsx";
import { KindsScreen } from "../../apps/ops/src/call-kinds/KindsScreen.tsx";
import { AddKind } from "../../apps/ops/src/call-kinds/AddKind.tsx";
import type { Kind, KindList } from "../../apps/ops/src/call-kinds/kinds-api.ts";
import { callKinds as copy } from "../../apps/ops/src/content/call-kinds.ts";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { newKind } from "../../src/policy/call-kinds.ts";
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

  it("mark what is new in their words, and show those on calls now beside them", () => {
    const by = { by: "asha@team.test", at: "2026-12-20T05:30:00.000Z" };
    const HISTORY: Kind["history"] = [
      { version: 2, approved: by, changes: [{ part: "brief" }, { part: "finds", name: "Wants a demo", how: "added" }] },
      { version: 1, approved: by, changes: null },
    ];
    const held = (version: number, brief: string, isApproved: boolean) => ({
      ...{ version, set: by, approved: isApproved ? by : null },
      shape: { ...newKind("growth"), opening_en: "Hello {{1}}.", brief },
    });
    const kind: Kind = {
      ...{ id: "demo_booking", name: "Demo booking", team: "growth", mine: true, retired: null, keeps: false },
      ...{
        used_by: [],
        held_by: [],
        files: [],
        too_long: null,
        history: HISTORY,
        revision: "11111111-1111-4111-8111-111111111111",
      },
      live: held(1, "Ask one thing.", true),
      draft: held(2, "Ask one thing. Then stop.", false),
    };
    act(() => {
      root.render(createElement(KindPage, { kind, onKind: () => undefined }));
    });
    expect([...page.querySelectorAll("[class*=words] p")].map((each) => each.textContent)).toEqual([
      "Hello {first name}.",
      copy.notWritten,
      "Ask one thing. Then stop.",
    ]);
    expect([...page.querySelectorAll("ins")].map((each) => each.textContent)).toEqual([" Then stop."]);
    expect(page.textContent).toContain(`${copy.scorecard.low}${copy.lowBelow(70)}`);
    expect([...page.querySelectorAll("li")].map((each) => each.textContent)).toEqual([
      `Asha, 20 Dec${copy.parts.brief}\n${copy.parts.finds}: Wants a demo`,
      `Asha, 20 Dec${copy.history.first}${copy.history.use}`,
    ]);
    const now = [...page.querySelectorAll<HTMLElement>("button, input")].find(
      (each) => (each.closest("label") ?? each).textContent === copy.versions.now,
    );
    act(() => {
      now?.click();
    });
    expect(page.querySelectorAll("ins")).toHaveLength(0);
    expect(page.textContent).not.toContain("Then stop.");

    // Short of a full desk, a tab at a time.
    vi.stubGlobal("matchMedia", (query: string) => ({
      ...{
        matches: query === MEDIA.belowDesk,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    }));
    act(() => {
      root.render(createElement(KindPage, { key: "narrow", kind, onKind: () => undefined }));
    });
    expect(page.textContent).not.toContain(copy.scorecard.title);
    act(() => {
      [...page.querySelectorAll("button")].find((each) => each.textContent === copy.tabs.finds)?.click();
    });
    expect(page.textContent).toContain(copy.scorecard.title);
    expect(page.textContent).not.toContain(copy.latestTest);
  });
});
