// Why a client was not told of their visit, beside the state of the message itself (src/lib/asked-not.ts).

import { z } from "@hono/zod-openapi";

export const WHY_NOT_TOLD = {
  said_no: z.boolean().optional().openapi({
    description:
      "Whether a no, a stop or an ask not to be contacted of their own stands against messages about their visits.",
  }),
  number_wrong: z.boolean().optional().openapi({
    description:
      "Whether their number was found to be somebody else's, on a call of ours or by staff, and has not changed since.",
  }),
};
