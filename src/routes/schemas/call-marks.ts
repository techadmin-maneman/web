// The marks of a call on a visit (src/domain/visits/call-marks.ts), as the board and the client's record answer them.

import { z } from "@hono/zod-openapi";

const onACall = {
  at: z.iso.datetime().openapi({ description: "When the call was." }),
  call: z.union([z.string(), z.null()]).openapi({
    description: "Its ID, once the client's Timeline has it; null until then, and where it is kept no more.",
  }),
};

export const CallMarksSchema = z
  .object({
    booked: z
      .union([z.object(onACall).strict(), z.null()])
      .openapi({ description: "The call it was booked on, whatever was changed since; null for none." }),
    moved: z
      .union([z.object({ ...onACall, was_start: z.iso.datetime() }).strict(), z.null()])
      .openapi({ description: "The call that moved it to where it is, and its start before; null once moved again." }),
  })
  .strict()
  .openapi("CallMarks");
