// What Home says of an add-on the technician added (apps/app/src/content/home.ts, docs/decisions/0430-add-ons.md): its
// length in the words the line on a changed demo uses beside it.

import { describe, expect, it } from "vitest";
import { home } from "../../../apps/app/src/content/home.ts";
import { plain } from "./plain-text.ts";

describe("an add-on's length on Home", () => {
  it("is an hour at 60 minutes, as the changed demo's line says it", () => {
    expect(plain(home.addOns.now(60, "Rs. 800"))).toContain("about an hour more.");
    expect(plain(home.addOns.nowFree(60))).toContain("about an hour more.");
    expect(plain(home.ownPatch.nowFree(60))).toContain("in about an hour.");
  });

  it("is its minutes otherwise", () => {
    expect(plain(home.addOns.now(30, "Rs. 800"))).toContain("about 30 minutes more.");
  });
});
