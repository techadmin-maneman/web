// Each settings rule's area (src/policy/areas.ts) is the Settings group whose page shows it, so the server and the
// console's pages agree on where a rule belongs once roles decide by area (docs/decisions/0334-the-areas.md).

import { describe, expect, it } from "vitest";
import { SETTINGS_PAGES } from "../../../../../apps/ops/src/route.ts";
import { RULE_GROUPS } from "../../../../../apps/ops/src/settings/rule-groups.ts";
import { SETTING_AREAS } from "../../../../../src/policy/areas.ts";

/** The rules kept apart from the page that shows them: purchase orders' approval is Finance's to set (ADR 0334). */
const SET_ELSEWHERE: Readonly<Record<string, string>> = {
  po_second_approval_above_rupees: "money",
  po_own_approval: "money",
  po_rupees_to_one: "money",
};

describe("a settings rule's area", () => {
  it("is the area of the Settings group whose page shows it, but where it is kept apart", () => {
    const pageOf = new Map<string, string>();
    for (const page of SETTINGS_PAGES) {
      for (const group of "rules" in page ? page.rules : []) pageOf.set(group, page.group);
    }
    const misplaced = RULE_GROUPS.flatMap((group) =>
      group.rules
        .filter((rule) => SETTING_AREAS[rule] !== (SET_ELSEWHERE[rule] ?? `settings_${pageOf.get(group.id) ?? "none"}`))
        .map((rule) => `${rule}: ${SETTING_AREAS[rule]}, shown under ${pageOf.get(group.id) ?? "no page"}`),
    );
    expect(misplaced).toEqual([]);
  });
});
