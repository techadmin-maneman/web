// Each settings rule's area (src/policy/areas.ts) is the Settings group whose page shows it, so the server and the
// console's pages agree on where a rule belongs once roles decide by area (docs/decisions/0334-the-areas.md).

import { describe, expect, it } from "vitest";
import { SETTINGS_PAGES } from "../../../../../apps/ops/src/route.ts";
import { RULE_GROUPS } from "../../../../../apps/ops/src/settings/rule-groups.ts";
import { SETTING_AREAS } from "../../../../../src/policy/areas.ts";

describe("a settings rule's area", () => {
  it("is the area of the Settings group whose page shows it", () => {
    const pageOf = new Map<string, string>();
    for (const page of SETTINGS_PAGES) {
      for (const group of "rules" in page ? page.rules : []) pageOf.set(group, page.group);
    }
    const misplaced = RULE_GROUPS.flatMap((group) =>
      group.rules
        .filter((rule) => SETTING_AREAS[rule] !== `settings_${pageOf.get(group.id) ?? "none"}`)
        .map((rule) => `${rule}: ${SETTING_AREAS[rule]}, shown under ${pageOf.get(group.id) ?? "no page"}`),
    );
    expect(misplaced).toEqual([]);
  });
});
