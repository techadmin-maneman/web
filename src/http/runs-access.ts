// Who runs access: shapes the business's roles, enforces the Staff list, and lets service tokens in
// (docs/decisions/0335-roles.md). A person with Settings · Team MANAGE given nationally, asked even while the list is
// not enforced, so no token and no one short of it changes what everyone may do.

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
    asked: "settings_team:manage:national",
    caller: access.caller.kind,
  });
  return false;
}
