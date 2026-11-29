// A chat is its client's city's (docs/decisions/0337-the-switch.md): Care at a city reads and answers its clients'
// chats alone, and a stranger's chat, which names no city, only one who reaches everywhere. Mounted on every route of
// one chat, after the Staff list's own check; a chat beyond reach reads as not found, as one that is gone.

import { createMiddleware } from "hono/factory";
import { cityOf } from "../domain/clients/places.ts";
import { reachesCity } from "../policy/access.ts";
import type { AppEnv } from "./context.ts";
import { refuse } from "./errors.ts";
import { reachOf } from "./staff-access.ts";

export const chatWithinReach = createMiddleware<AppEnv>(async (c, next) => {
  const id = c.req.param("id");
  const reached = await reachOf(c, { department: "customer_care", level: "view", area: "clients_care" });
  if (reached.kind === "everywhere" || id === undefined) return next();
  if (!reachesCity(reached, await cityOf(c.env.DB, "conversation", id))) return refuse(c, "not_found");
  return next();
});
