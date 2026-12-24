// A name ops give something of their own, as a flow or a message: one that can be read, kept as it reads.

import { z } from "@hono/zod-openapi";
import { asRead, isReadable } from "../../policy/word-checks.ts";

export const nameUpTo = (longest: number) =>
  z.string().overwrite(asRead).min(1).max(longest).refine(isReadable, "not a name that can be read");
