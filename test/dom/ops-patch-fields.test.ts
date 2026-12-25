// The boxes for a hair patch we did not supply (apps/ops/src/clients/PatchFields.tsx), on a client's page and as a
// contact with a lead is logged: what falls due is said beneath them once a date is in, and nothing holds room till then.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PatchFields, usePatchAsked } from "../../apps/ops/src/clients/PatchFields.tsx";
import { currentPatch } from "../../apps/ops/src/content/current-patch.ts";
import { monthsWorn, PATCH_RULE } from "../../src/policy/current-patch.ts";
import { plain } from "../node/front-ends/plain-text.ts";

const LENGTHS = { months: monthsWorn(PATCH_RULE), serviceDays: 30 };
const WORN = { brand: "Norvane", kind: "mono", fitted_month: null, ends_month: null, last_service_date: null } as const;

function Boxes({ serviced }: { readonly serviced: string | null }) {
  const asked = usePatchAsked({ ...WORN, last_service_date: serviced }, LENGTHS);
  return createElement(PatchFields, { asked, busy: false, refused: () => null });
}

let page: HTMLDivElement;
let root: Root;
beforeEach(() => {
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const drawn = (serviced: string | null): HTMLElement[] => {
  act(() => {
    root.render(createElement(Boxes, { serviced }));
  });
  return [...page.children] as HTMLElement[];
};

describe("what falls due, beneath the boxes of a hair patch", () => {
  it("takes no room while no date is filled in", () => {
    const parts = drawn(null);
    expect(parts).toHaveLength(4);
    expect(parts.filter((part) => part.textContent === "")).toEqual([]);
  });

  it("is said once a date is", () => {
    const last = drawn("2026-08-20").at(-1);
    expect(plain(last?.textContent ?? "")).toBe(currentPatch.serviceAlone("19 Sep 2026"));
  });
});
