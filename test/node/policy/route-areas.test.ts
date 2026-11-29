// The roles design's areas (src/policy/areas.ts, docs/decisions/0334-the-areas.md): every route, settings rule and
// group of tasks has one, as today's table gives each a department, so roles can take over without a gap.

import { describe, expect, it } from "vitest";
import { AREAS, SETTING_AREAS, TASK_AREAS } from "../../../src/policy/areas.ts";
import { OWN_DEPARTMENTS, ROUTE_NEEDS, SIGNED_IN } from "../../../src/policy/console-routes.ts";
import { OPS_SETTINGS } from "../../../src/policy/ops-settings.ts";
import { BY_RULE, OWN_AREAS, ROUTE_AREAS } from "../../../src/policy/route-areas.ts";
import { TASK_GROUPS } from "../../../src/policy/tasks.ts";

const listed = Object.entries(ROUTE_NEEDS).filter(([, need]) => need !== SIGNED_IN);

describe("the areas", () => {
  it("give every route but those anyone signed in may call an area, and name no other route", () => {
    expect(Object.keys(ROUTE_AREAS).sort()).toEqual(listed.map(([route]) => route).sort());
  });

  it("keep to the caller's own areas exactly where today's routes keep to their own departments", () => {
    const own = listed.filter(([, need]) => need !== SIGNED_IN && need.department === OWN_DEPARTMENTS);
    const ownAreas = Object.entries(ROUTE_AREAS).filter(([, area]) => area === OWN_AREAS);
    expect(ownAreas.map(([route]) => route).sort()).toEqual(own.map(([route]) => route).sort());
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

  it("give every group of tasks an area", () => {
    expect(Object.keys(TASK_AREAS).sort()).toEqual([...TASK_GROUPS].sort());
  });
});
