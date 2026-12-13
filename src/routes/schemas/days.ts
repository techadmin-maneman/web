// The days a list is narrowed to, as every list that takes them asks for them.

import { z } from "@hono/zod-openapi";

export const DaysQuery = {
  from: z.iso.date().optional().openapi({ description: "India's date, the first included." }),
  to: z.iso.date().optional().openapi({ description: "India's date, the last included." }),
};
