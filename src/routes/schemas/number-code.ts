// The WhatsApp code that proved a number, as the forms after it name it (src/routes/public/number-codes.ts).

import { z } from "@hono/zod-openapi";

/** The ID of a code that proved the number, which every booking and /try's gate need. */
export const NumberCodeIdSchema = z.uuid().openapi({
  description:
    "The code that proved the number (POST /api/number-code/verify). It proves it for 30 minutes after it was entered.",
});
