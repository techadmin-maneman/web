// What a flow's draft says to the console (./flows.ts): what it changes of the version in force, and what stops it going
// live.

import { z } from "@hono/zod-openapi";
import { WORDING_STANDINGS } from "../../policy/wording-standings.ts";

/** A step, path or fall-off a change or a fault is of, by its ID, for the page to name. */
const Named = z.string();
const Path = z.number().int();
/** The way a step was put on: after a step or on a branch's path, first on a path aside, or of a fall-off's own. */
const PutOnSchema = z.union([
  z.object({ step: z.union([Named, z.null()]), path: z.union([Path, z.literal("past"), z.null()]) }).strict(),
  z.object({ aside: Named }).strict(),
  z.object({ fall: Named }).strict(),
  z.null(),
]);
const ChangeSchema = z
  .union([
    z.object({ change: z.enum(["added", "moved"]), step: Named, on: PutOnSchema }).strict(),
    z
      .object({
        change: z.enum(["removed", "until", "past", "goes", "late", "unless", "off", "call", "paths_order"]),
        step: Named,
      })
      .strict(),
    z.object({ change: z.enum(["aside_named", "aside_leads"]), aside: Named }).strict(),
    z
      .object({ change: z.literal("leads"), step: z.union([Named, z.null()]), path: z.union([Path, z.null()]) })
      .strict(),
    z.object({ change: z.enum(["path_added", "path_removed", "path_asks"]), step: Named, path: Path }).strict(),
    z.object({ change: z.enum(["fall_added", "fall_removed", "fall_changed"]), fall: Named }).strict(),
  ])
  .openapi("FlowChange");

const FaultSchema = z
  .union([
    z.object({ check: z.literal("waits"), step: Named, before: Named }).strict(),
    z.object({ check: z.literal("nowhere"), of: z.enum(["step", "fall", "aside"]), id: Named }).strict(),
    z.object({ check: z.enum(["unreached", "launches", "approved"]), step: Named }).strict(),
    z.object({ check: z.literal("calls_off") }).strict(),
    z.object({ check: z.literal("new_words"), step: Named, standing: z.enum(WORDING_STANDINGS) }).strict(),
    z.object({ check: z.literal("untrue"), step: Named, word: z.string(), wait: z.union([Named, z.null()]) }).strict(),
    z.object({ check: z.literal("words"), step: Named, problem: z.string() }).strict(),
    z.object({ check: z.literal("whole"), problem: z.string() }).strict(),
  ])
  .openapi("FlowFault");

export const DraftStateSchema = z
  .object({
    changes: z.array(ChangeSchema).openapi({ description: "What it changes of the version in force." }),
    faults: z.array(FaultSchema).openapi({ description: "What stops it being published; none where it may be." }),
    edited_by: z.union([z.string(), z.null()]),
    edited_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("FlowDraft");
