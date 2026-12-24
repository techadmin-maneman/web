// The kind of a message ops wrote, in its drawer (apps/ops/src/flows/KindRow.tsx), against the API's own contract.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDITING } from "../../apps/ops/src/content/common.ts";
import { adding as copy } from "../../apps/ops/src/content/flow-add.ts";
import type { FlowPage } from "../../apps/ops/src/flows/flow-view.ts";
import { KindRow } from "../../apps/ops/src/flows/KindRow.tsx";
import { states } from "../../packages/ui/words.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { answered } from "./render-hook.ts";

const ID = `own_${"a1".repeat(12)}`;
const OWN = {
  ...{ message: ID, name: "Pick another day", kind: "visit", kind_locked: false, consent: "whatsapp_visits" },
  ...{ about_visit: true, copied_from: null, locked: false, revision: "first" },
};
const PROMOTIONAL = { ...OWN, kind: "promotional", consent: "whatsapp_launches", revision: "second" };

let page: HTMLDivElement;
let root: Root;
let sent: unknown[];
let kept: typeof OWN;
let isDown: boolean;
let write: () => Response;
const onChanged = vi.fn(() => Promise.resolve());

const refused = (code: string, status: number) => Response.json({ error: { code, request_id: "r" } }, { status });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  openDialogsAsJsdomCan();
  [sent, kept, isDown] = [[], OWN, false];
  onChanged.mockClear();
  const answers = (url: string, init?: RequestInit) => {
    if (url.includes("/api/whoami")) return refused("internal_error", 500);
    if ((init?.method ?? "GET") === "GET") {
      return isDown ? refused("internal_error", 500) : Response.json({ messages: [kept] });
    }
    sent.push(JSON.parse(typeof init?.body === "string" ? init.body : "null"));
    return write();
  };
  vi.stubGlobal("fetch", contractChecked("ops", answers));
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

const open = (mayEdit = true) =>
  act(async () => {
    const said = { template: ID, consent: "whatsapp_visits" } as FlowPage["flow"]["messages"][number];
    root.render(createElement(KindRow, { said, mayEdit, onChanged }));
    await answered();
  });
const press = (name: string) =>
  act(async () => {
    const found = [...document.querySelectorAll("button")].find(
      (each) => each.textContent.trim() === name || each.getAttribute("aria-label") === name,
    );
    if (found === undefined) throw new Error(`no button "${name}"`);
    found.click();
    await answered();
  });
const choosePromotional = async () => {
  await press(`${EDITING.change} ${copy.kind}`);
  act(() => {
    const box = document.querySelector("select");
    if (box === null) throw new Error("no box");
    box.value = "promotional";
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await press(EDITING.save);
};

describe("the kind of a message ops wrote", () => {
  it("is changed over the message as it was read, its name with it, and its words are read again", async () => {
    await open();
    write = () => {
      kept = PROMOTIONAL;
      return Response.json({ message: PROMOTIONAL });
    };
    await choosePromotional();
    expect(sent).toEqual([{ name: OWN.name, kind: "promotional", revision: "first" }]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(copy.kinds.promotional);
  });

  it("stays where a flow that is on sends it, which the row says", async () => {
    await open();
    write = () => refused("in_use", 409);
    await choosePromotional();
    expect(document.body.textContent).toContain(copy.kindErrors.in_use);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("changed by someone else first, is sent again over theirs", async () => {
    await open();
    write = () => {
      kept = { ...OWN, revision: "theirs" };
      return refused("superseded", 409);
    };
    await choosePromotional();
    expect(document.body.textContent).toContain(copy.kindErrors.superseded);
    await press(EDITING.save);
    expect(sent.at(-1)).toMatchObject({ kind: "promotional", revision: "theirs" });
  });

  it("says that it couldn't be read to whoever may change it, and is changed once it is", async () => {
    isDown = true;
    await open(false);
    expect(page.textContent).not.toContain(states.failed);
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    await open();
    expect(page.textContent).toContain(copy.kinds.visit);
    expect(page.textContent).toContain(states.failed);
    isDown = false;
    await press(states.retry);
    expect(page.textContent).not.toContain(states.failed);
    await press(`${EDITING.change} ${copy.kind}`);
    expect(document.querySelector("select")).not.toBeNull();
  });

  it("is read alone by whoever may not change it, and where it is locked", async () => {
    await open(false);
    expect(document.body.textContent).toContain(copy.kinds.visit);
    expect(page.querySelector("button")).toBeNull();
    for (const lock of [{ locked: true }, { kind_locked: true }]) {
      kept = { ...OWN, ...lock };
      act(() => {
        root.unmount();
      });
      root = createRoot(page);
      await open();
      expect(page.querySelector("button")).toBeNull();
    }
  });
});
