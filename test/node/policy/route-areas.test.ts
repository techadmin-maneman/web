// The roles design's areas (src/policy/areas.ts, docs/decisions/0334-the-areas.md): every route, settings rule and
// group of tasks has one, as today's table gives each a department, so roles can take over without a gap.

import { describe, expect, it } from "vitest";
import { alertDepartment } from "../../../src/policy/alerts.ts";
import { alertArea, AREAS, SETTING_AREAS, TASK_AREAS } from "../../../src/policy/areas.ts";
import { OWN_DEPARTMENTS, ROUTE_NEEDS, SIGNED_IN } from "../../../src/policy/console-routes.ts";
import { OPS_SETTINGS } from "../../../src/policy/ops-settings.ts";
import { BY_RULE, OWN_AREAS, ROUTE_AREAS } from "../../../src/policy/route-areas.ts";
import { TASK_GROUPS } from "../../../src/policy/tasks.ts";

const listed = Object.entries(ROUTE_NEEDS).filter(([, need]) => need !== SIGNED_IN);

describe("the areas", () => {
  it("give every route but those anyone signed in may call an area, and name no other route", () => {
    expect(Object.keys(ROUTE_AREAS).sort()).toEqual(listed.map(([route]) => route).sort());
  });

  // Closing a task is Operations' route today, but it closes Care's and Supply chain's groups too, each kept to the
  // groups the caller acts on: in the areas it keeps to the caller's own, as the board does.
  it("keep to the caller's own areas where today's routes keep to their own departments, and in closing a task", () => {
    const own = listed.filter(([, need]) => need !== SIGNED_IN && need.department === OWN_DEPARTMENTS);
    const ownAreas = Object.entries(ROUTE_AREAS).filter(([, area]) => area === OWN_AREAS);
    expect(ownAreas.map(([route]) => route).sort()).toEqual(
      [...own.map(([route]) => route), "POST /api/tasks/{group}/{id}/close"].sort(),
    );
  });

  it("read and change the settings rules by each rule's own area, and nothing else so", () => {
    const byRule = Object.entries(ROUTE_AREAS).filter(([, area]) => area === BY_RULE);
    expect(byRule.map(([route]) => route).sort()).toEqual(["GET /api/settings", "POST /api/settings/{name}"]);
  });

  it("each hold at least one route, rule or group of tasks", () => {
    const held = new Set<string>([
      ...Object.values(ROUTE_AREAS),
      ...Object.values(SETTING_AREAS),
      ...Object.values(TASK_AREAS),
    ]);
    expect(AREAS.filter((area) => !held.has(area))).toEqual([]);
  });

  it("give every settings rule an area", () => {
    expect(Object.keys(SETTING_AREAS).sort()).toEqual(OPS_SETTINGS.map((rule) => rule.name).sort());
  });

  it("give each kind of alert the area of its department, stock's to Supply chain, and the system's to System", () => {
    expect(alertArea("sos")).toBe("dispatch");
    expect(alertArea("low_stock")).toBe("supply_chain");
    expect(alertArea("stock_expiring")).toBe("supply_chain");
    expect(alertArea("transfer_overdue")).toBe("supply_chain");
    for (const kind of ["low_stock", "stock_expiring", "transfer_overdue"])
      expect(alertDepartment(kind)).toBe("operations");
    expect(alertArea("refund_failed")).toBe("money");
    expect(alertArea("a_kind_no_list_names")).toBe("settings_system");
  });

  it("give every group of tasks an area", () => {
    expect(Object.keys(TASK_AREAS).sort()).toEqual([...TASK_GROUPS].sort());
  });
});
