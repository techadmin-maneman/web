// What a task about one of the assistant's calls turns on, as GET /api/tasks answers it (./tasks.schemas.ts).

import { z } from "@hono/zod-openapi";
import { CHANNEL_CODES } from "../../policy/channels.ts";

export const facts = <Group extends string, Shape extends z.ZodRawShape>(group: Group, shape: Shape) =>
  z.object({ group: z.literal(group), ...shape }).strict();

const OF_A_CALL = {
  note: z.string().nullable().openapi({ description: "What the assistant noted of their last call; null for none." }),
  to_us: z.boolean().openapi({ description: "Whether they called us." }),
};
export const CALL_FACTS = [
  facts("asked_for_person", OF_A_CALL),
  facts("told_problem", OF_A_CALL),
  facts("call_not_known", { to_us: OF_A_CALL.to_us }),
  facts("call_this_number", {
    flow: z.string(),
    flow_name: z.string(),
    step: z.string().openapi({ description: "The call's step in the flow." }),
    nth: z.number().int().openapi({ description: "Which of the flow's calls it is, from 1." }),
    channel: z.enum(CHANNEL_CODES).openapi({ description: "How they found us." }),
  }),
] as const;
