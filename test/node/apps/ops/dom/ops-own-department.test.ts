// The department a task someone writes is first offered to (apps/ops/src/tasks/own-department.ts): where their role
// reaches highest, by the built-in roles.

import { describe, expect, it } from "vitest";
import { ownDepartment } from "../../../../../apps/ops/src/tasks/own-department.ts";
import { BUILT_IN_ROLES } from "../../../../../src/policy/roles.ts";

describe("a written task's own department", () => {
  it("is where the role works, not what it only reads", () => {
    expect(ownDepartment(BUILT_IN_ROLES.care_agent.levels)).toBe("customer_care");
    expect(ownDepartment(BUILT_IN_ROLES.care_manager.levels)).toBe("customer_care");
    expect(ownDepartment(BUILT_IN_ROLES.finance.levels)).toBe("finance");
    expect(ownDepartment(BUILT_IN_ROLES.growth.levels)).toBe("growth");
    expect(ownDepartment(BUILT_IN_ROLES.dispatcher.levels)).toBe("operations");
    expect(ownDepartment(BUILT_IN_ROLES.supply_chain.levels)).toBe("operations");
  });

  it("is Operations for a role that reaches everything, or for none", () => {
    expect(ownDepartment(BUILT_IN_ROLES.admin.levels)).toBe("operations");
    expect(ownDepartment(undefined)).toBe("operations");
  });
});
