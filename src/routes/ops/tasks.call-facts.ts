// What a task about one of the assistant's calls turns on, as GET /api/tasks answers it (./tasks.schemas.ts).

import { z } from "@hono/zod-openapi";
import { CHANNEL_CODES } from "../../policy/channels.ts";

export const facts = <Group extends string, Shape extends z.ZodRawShape>(group: Group, shape: Shape) =>
  z.object({ group: z.literal(group), ...shape }).strict();

export const CALL_FACTS = [
  facts("asked_for_person", {
    note: z.string().nullable().openapi({ description: "What the assistant noted of the call; null for none." }),
  }),
  facts("call_not_known", {}),
  facts("call_this_number", {
    flow: z.string(),
    flow_name: z.string(),
    step: z.string().openapi({ description: "The call's step in the flow." }),
    nth: z.number().int().openapi({ description: "Which of the flow's calls it is, from 1." }),
    channel: z.enum(CHANNEL_CODES).openapi({ description: "How they found us." }),
  }),
] as const;
