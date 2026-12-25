// What a flow says to the console (./flows.ts) of its messages, and of its draft: what it changes of the version in force,
// and what stops it going live.

import { z } from "@hono/zod-openapi";
import { CallKindShape } from "../../policy/call-kinds.ts";
import { MESSAGE_CONSENTS } from "../../policy/consents.ts";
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
        change: z.enum([
          "removed",
          "until",
          "past",
          "goes",
          "late",
          "unless",
          "off",
          "call_kind",
          "call",
          "paths_order",
        ]),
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
    z.object({ check: z.enum(["unreached", "launches", "approved", "day", "no_kind"]), step: Named }).strict(),
    z.object({ check: z.enum(["empty", "calls_off"]) }).strict(),
    z.object({ check: z.literal("new_words"), step: Named, standing: z.enum(WORDING_STANDINGS) }).strict(),
    z
      .object({
        ...{ check: z.literal("answer_gone"), step: Named, call: Named, answer: Named },
        choice: z.union([z.string(), z.null()]).openapi({
          description: "The choice of that answer the kind has not; null where it has not the answer at all.",
        }),
      })
      .strict(),
    z.object({ check: z.literal("untrue"), step: Named, word: z.string(), wait: z.union([Named, z.null()]) }).strict(),
    z.object({ check: z.literal("words"), step: Named, problem: z.string() }).strict(),
    z.object({ check: z.literal("whole"), problem: z.string() }).strict(),
  ])
  .openapi("FlowFault");

const StepWordsSchema = z
  .object({
    body: z.string(),
    buttons: z.array(z.string()).openapi({
      description: "What each of its buttons says, in order, but the one that stops messages.",
    }),
    stop: z.union([z.string(), z.null()]).openapi({
      description: "What its button that stops messages says; null for one without it.",
    }),
  })
  .strict()
  .openapi("FlowMessageWords");

export const StepMessageSchema = z
  .object({
    template: z.string().openapi({ description: "The message, as a step's `template` names it." }),
    name: z.union([z.string(), z.null()]).openapi({
      description: "What ops call one they wrote; null for one of the code's.",
    }),
    approved: z.boolean().openapi({ description: "Whether WhatsApp has approved it; one it has not is not sent." }),
    consent: z.union([z.enum(MESSAGE_CONSENTS), z.null()]).openapi({
      description: "What the client must have said yes to for it to go; null where nothing is needed.",
    }),
    promotional: z.boolean().openapi({ description: "Whether it goes only in the hours of promotional messages." }),
    en: z.union([StepWordsSchema, z.null()]).openapi({
      description: "Null for a sign-in code, whose words are WhatsApp's own.",
    }),
    hi: z.union([StepWordsSchema, z.null()]).openapi({ description: "Null where no Hindi is written." }),
    hi_approved: z.boolean().openapi({
      description: "Whether WhatsApp has approved the Hindi; until it has, everyone gets the English.",
    }),
    new_words: z.union([z.enum(WORDING_STANDINGS), z.null()]).openapi({
      description: "Where its new words stand; null where it has none.",
    }),
  })
  .strict()
  .openapi("FlowMessage");

export const DraftStateSchema = z
  .object({
    changes: z.array(ChangeSchema).openapi({ description: "What it changes of the version in force." }),
    faults: z.array(FaultSchema).openapi({ description: "What stops it being published; none where it may be." }),
    edited_by: z.union([z.string(), z.null()]),
    edited_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("FlowDraft");

/** A kind a flow's call may be of. */
export const CallKindNow = z
  .object({
    id: z.string(),
    name: z.string(),
    finds: CallKindShape.shape.finds,
    told: CallKindShape.shape.told,
    waits: z.boolean().openapi({ description: "Whether its calls wait, as its agent at the provider is not ready." }),
  })
  .strict();

/** The kinds as a flow's page reads them. */
export const FlowKindsShape = {
  call_kinds: z.array(CallKindNow).openapi({
    description: "The kinds a call of it may be of, in their list's order: those approved and not retired.",
  }),
  retired_kinds: z.array(z.object({ id: z.string(), name: z.string() }).strict()).openapi({
    description: "The kinds retired since, which words before may still be of.",
  }),
};
