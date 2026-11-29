// How many active clients each city or pincode has, counted within the reader's reach as Packages counts its own
// (ADR 0313), so a person whose access holds one city reads that city's clients alone.

import type { Context } from "hono";
import { activeClientsBy } from "../domain/clients/active-clients.ts";
import { reachBinding } from "../domain/clients/places.ts";
import type { AppEnv } from "./context.ts";
import { stageDays } from "./ops-inputs.ts";
import { reachOf } from "./staff-access.ts";
import type { Department } from "../policy/access.ts";

export const activeWithinReach = (c: Context<AppEnv>, by: "city" | "pincode", department: Department) =>
  Promise.all([stageDays(c), reachOf(c, department, "view")]).then(([days, reached]) =>
    activeClientsBy(c.env.DB, by, days, reachBinding(reached)),
  );
