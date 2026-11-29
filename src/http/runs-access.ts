// Who runs access: shapes the business's roles, reads the proposal, and makes the switch (docs/decisions/0335-roles.md,
// 0337-the-switch.md). A national Admin, a person, asked even while the Staff list is not enforced, so no token and no
// one short of it changes what everyone may do.

import type { Context } from "hono";
import { routePath } from "hono/route";
import type { CallerAccess } from "../policy/access.ts";
import { runsAccess } from "../policy/decide.ts";
import type { AppEnv } from "./context.ts";

/** Whether the caller runs access; a refusal is logged as the Staff list logs one. */
export function mayRunAccessHere(c: Context<AppEnv>, access: CallerAccess): boolean {
  if (runsAccess(access)) return true;
  c.var.log.warn("staff_access_refused", {
    route: routePath(c, -1),
    method: c.req.method,
    asked: "admin:manage:national",
    caller: access.caller.kind,
  });
  return false;
}
