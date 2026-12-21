// The roles design's areas (src/policy/areas.ts, docs/decisions/0334-the-areas.md): every route names one, or keeps to
// each caller's own, and every settings rule and group of tasks has one.

import { describe, expect, it } from "vitest";
import { alertDepartment } from "../../../src/policy/alerts.ts";
import { alertArea, AREAS, SETTING_AREAS, TASK_AREAS } from "../../../src/policy/areas.ts";
import { ROUTE_NEEDS, RULES, SIGNED_IN, type RouteNeed } from "../../../src/policy/console-routes.ts";
import { OPS_SETTINGS } from "../../../src/policy/ops-settings.ts";
import { TASK_GROUPS } from "../../../src/policy/tasks.ts";

const listed = Object.entries(ROUTE_NEEDS).flatMap(([route, need]): [string, RouteNeed][] =>
  need === SIGNED_IN ? [] : [[route, need]],
);

describe("the areas", () => {
  it("give every route but those anyone signed in may call one area or more", () => {
    expect(listed.filter(([, need]) => [need.area].flat().length === 0).map(([route]) => route)).toEqual([]);
  });

  // Closing a task closes Care's and Supply chain's groups too, each kept to the groups the caller acts on: it keeps
  // to the caller's own areas, as the board does.
  it("keep to the caller's own areas on Tasks and its alerts, and in closing a task", () => {
    const own = listed.filter(([, need]) => need.ownAreas === true).map(([route]) => route);
    expect(own.sort()).toEqual(
      [
        "GET /api/tasks",
        "GET /api/tasks/done",
        "PUT /api/tasks/{group}/{id}/owner",
        "POST /api/tasks",
        "POST /api/tasks/staff/{id}/done",
        "POST /api/tasks/{group}/{id}/snooze",
        "POST /api/tasks/{group}/{id}/unsnooze",
        "POST /api/tasks/{group}/{id}/close",
        "GET /api/alerts",
        "POST /api/alerts/{id}/resolve",
        "POST /api/alerts/{id}/send-again",
      ].sort(),
    );
  });

  it("read and change the settings rules by each rule's own area, and nothing else so", () => {
    const byRule = listed.filter(([, need]) => need.area === RULES).map(([route]) => route);
    expect(byRule.sort()).toEqual(["GET /api/settings", "POST /api/settings/{name}"]);
  });

  it("each hold at least one route, rule or group of tasks", () => {
    const held = new Set<string>([
      ...listed.flatMap(([, need]) => (need.ownAreas === true || need.area === RULES ? [] : [need.area].flat())),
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

  // Marking one done clears the refusal kept on its record, which Money and Supply chain read, so it is theirs.
  it("give Books' word on a kept charge to Money, and on a receipt's bill or a claim's credit to Supply chain", () => {
    for (const kind of ["books_kept_refused", "books_kept_failed"]) expect(alertArea(kind)).toBe("money");
    for (const kind of ["books_bill_refused", "books_bill_failed", "books_credit_refused", "books_credit_failed"])
      expect(alertArea(kind)).toBe("supply_chain");
  });

  it("give every group of tasks an area", () => {
    expect(Object.keys(TASK_AREAS).sort()).toEqual([...TASK_GROUPS].sort());
  });
});
