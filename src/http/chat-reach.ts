// A chat is its client's city's (docs/decisions/0337-the-switch.md): Care at a city reads and answers its clients'
// chats alone, and a stranger's chat, which names no city, only one who reaches everywhere. Mounted on every route of
// one chat, after the Staff list's own check, it asks the reach of the route's own level and area, so a reply needs Act
// where the chat is; a chat beyond reach reads as not found, as one that is gone.

import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { cityOf } from "../domain/clients/places.ts";
import { reachesCity } from "../policy/access.ts";
import { needOf, OWN_DEPARTMENTS, SIGNED_IN } from "../policy/console-routes.ts";
import type { AppEnv } from "./context.ts";
import { refuse } from "./errors.ts";
import { reachOf } from "./staff-access.ts";

export const chatWithinReach = createMiddleware<AppEnv>(async (c, next) => {
  const id = c.req.param("id");
  const need = needOf(c.req.method, routePath(c, -1));
  if (id === undefined || need === undefined || need === SIGNED_IN || need.department === OWN_DEPARTMENTS) {
    return next();
  }
  const reached = await reachOf(c, need);
  if (reached.kind === "everywhere") return next();
  if (!reachesCity(reached, await cityOf(c.env.DB, "conversation", id))) return refuse(c, "not_found");
  return next();
});
