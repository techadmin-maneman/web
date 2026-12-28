// What the console is told of a call made to us, in the Timeline's answer, a chat's, and that of one to review.

import { z } from "@hono/zod-openapi";
import { LED_TO } from "../../domain/calls/call-tasks.ts";
import { PASSED, RESULTS_TO_US } from "../../policy/calls-to-us.ts";

export const cameToUsFields = {
  passed: z
    .union([z.enum(PASSED), z.null()])
    .openapi({ description: "Whether Care took it; null where it was not passed to them." }),
  told_problem: z.boolean().openapi({ description: "They told of a problem with their hair patch." }),
  new_lead: z.boolean().openapi({ description: "The call made them a lead." }),
};
export const toldToUsFields = {
  result: z.enum(RESULTS_TO_US),
  text: z.union([z.string(), z.null()]).openapi({ description: "The call in a line or two." }),
  seconds: z.number().int().openapi({ description: "How long the call was." }),
  ...cameToUsFields,
  led_to: z.array(z.object({ group: z.enum(LED_TO), open: z.boolean() }).strict()).openapi({
    description: "The tasks it left Care, each open while what the call asked for is still to be done.",
  }),
};
