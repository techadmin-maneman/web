// Activity in the console (apps/ops/src/activity/ActivityScreen.tsx): the audit log is read once when the page opens
// and once each time what it is narrowed to changes, never again on its own.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivityScreen } from "../../apps/ops/src/activity/ActivityScreen.tsx";
import { activity } from "../../apps/ops/src/content/activity.ts";
import { contractChecked } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

let page: HTMLDivElement;
let root: Root;
let reads: string[];

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)));

const show = () => {
  act(() => {
    [...document.body.querySelectorAll("button")]
      .find((each) => each.textContent.trim() === activity.filters.show)
      ?.click();
  });
};

/** A date typed in, or cleared, as the browser's own picker does. */
function dateTo(input: HTMLInputElement | null, value: string) {
  act(() => {
    if (input === null) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function choose(select: HTMLSelectElement | null, value: string) {
  act(() => {
    if (select === null) return;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  // A filter's drawer elsewhere on the page opens as a modal dialog.
  openDialogsAsJsdomCan();
  reads = [];
  vi.stubGlobal(
    "fetch",
    contractChecked("ops", (url: string) => {
      const address = new URL(url, "https://ops.maneman.test");
      if (address.pathname === "/api/activity") {
        reads.push(address.search);
        return Promise.resolve(Response.json({ entries: [], next_cursor: null }));
      }
      return Promise.resolve(Response.json({ error: { code: "unavailable", request_id: "r-1" } }, { status: 503 }));
    }),
  );
  window.history.replaceState(null, "", "/activity?person=p-1");
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.unstubAllGlobals();
});

describe("the Activity page", () => {
  it("reads the log once when it opens, and once more when a filter comes off", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    await settle();
    expect(reads).toEqual(["?person=p-1"]);
    expect(document.body.textContent).toContain(activity.empty);

    const remove = document.body.querySelector<HTMLButtonElement>(
      `button[aria-label="${activity.filters.remove(`${activity.filters.person} · p-1`)}"]`,
    );
    act(() => {
      remove?.click();
    });
    await settle();
    await settle();
    expect(reads).toEqual(["?person=p-1", ""]);
  });

  it("reads nothing while the boxes are filled, once when they are applied, and not again for the same", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    const who = document.body.querySelector<HTMLSelectElement>(`form[aria-label="${activity.filters.label}"] select`);
    const kind = who?.options[1]?.value ?? "";
    choose(who, kind);
    await settle();
    expect(reads).toEqual(["?person=p-1"]);

    show();
    await settle();
    expect(reads).toEqual(["?person=p-1", `?actor_kind=${kind}&person=p-1`]);
    show();
    await settle();
    expect(reads).toHaveLength(2);
  });

  // Clear left the form's draft empty while the address kept the client: the next Show sent the choice without it.
  it("keeps the client a link narrowed to through Clear, into the next filter shown", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    act(() => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === activity.filters.clear)
        ?.click();
    });
    await settle();
    const who = document.body.querySelector<HTMLSelectElement>(`form[aria-label="${activity.filters.label}"] select`);
    const kind = who?.options[1]?.value ?? "";
    choose(who, kind);
    show();
    await settle();
    const asked = new URLSearchParams(reads.at(-1));
    expect([asked.get("actor_kind"), asked.get("person")]).toEqual([kind, "p-1"]);
  });

  it("reads the pages opened too when its box in the bar is ticked, and keeps them through the filters' Clear", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    const box = [...document.body.querySelectorAll("label")]
      .find((each) => each.textContent.trim() === activity.filters.reads)
      ?.querySelector("input");
    act(() => {
      box?.click();
    });
    await settle();
    expect(reads).toEqual(["?person=p-1", "?person=p-1&reads=include"]);

    act(() => {
      [...document.body.querySelectorAll("button")]
        .find((each) => each.textContent.trim() === activity.filters.clear)
        ?.click();
    });
    await settle();
    expect(reads.at(-1)).toBe("?person=p-1&reads=include");
  });

  // A day applied had its chip to take it off; with the chip gone, the picker's own clear must do it.
  it("takes a day off on its own when the picker clears it", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    const from = document.body.querySelector<HTMLInputElement>(`input[aria-label="${activity.filters.from}"]`);
    dateTo(from, "2026-09-01");
    show();
    await settle();
    expect(new URLSearchParams(reads.at(-1)).get("from")).toBe("2026-09-01");
    dateTo(from, "");
    show();
    await settle();
    expect(new URLSearchParams(reads.at(-1)).get("from")).toBeNull();
  });

  // The bar was built again whenever its address changed: a choice not yet shown was lost when the box was ticked.
  it("keeps a choice not yet shown through the pages-opened box, into the next filter shown", async () => {
    await act(async () => {
      root.render(createElement(ActivityScreen));
      await Promise.resolve();
    });
    await settle();
    const who = document.body.querySelector<HTMLSelectElement>(`form[aria-label="${activity.filters.label}"] select`);
    const kind = who?.options[1]?.value ?? "";
    choose(who, kind);
    const box = [...document.body.querySelectorAll("label")]
      .find((each) => each.textContent.trim() === activity.filters.reads)
      ?.querySelector("input");
    act(() => {
      box?.click();
    });
    await settle();
    show();
    await settle();
    const asked = new URLSearchParams(reads.at(-1));
    expect([asked.get("actor_kind"), asked.get("reads"), asked.get("person")]).toEqual([kind, "include", "p-1"]);
  });
});
