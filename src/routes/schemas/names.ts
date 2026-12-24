// A name ops give something of their own, as a flow or a message: one that can be read.

import { z } from "@hono/zod-openapi";
import { isReadable } from "../../policy/word-checks.ts";

export const nameUpTo = (longest: number) =>
  z.string().trim().min(1).max(longest).refine(isReadable, "not a name that can be read");
