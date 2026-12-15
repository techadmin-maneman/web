// Leads as the console reads and changes them (docs/decisions/0413-leads-for-growth.md).

import { z } from "@hono/zod-openapi";
import { PATCH_KINDS } from "../../config/patch-kinds.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { LEAD_LOG_KINDS } from "../../domain/leads/lead-log.ts";
import { NEXT_REASONS } from "../../domain/leads/next-contact.ts";
import { CHANNEL_CODES } from "../../policy/channels.ts";
import { CONTACT_OUTCOMES, CONTACT_WAYS, LEAD_STEPS } from "../../policy/leads.ts";
import { LOST_OBJECTION_MAX } from "../../policy/lost-leads.ts";
import { MonthsWornSchema } from "./current-patch.ts";
import { LEAD_NUMBER_STANDING } from "./number-checked.ts";

const at = z.iso.datetime();
const words = z.union([z.string(), z.null()]);

export const LeadSchema = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ description: "Empty for someone who has given us none: their number stands in." }),
    mobile: z.string(),
    joined_at: at.openapi({ description: "When they first reached us." }),
    city: words.openapi({
      description: "Their address's, else the one staff set, else where they last booked or asked.",
    }),
    channel: z.union([z.enum(CHANNEL_CODES), z.null()]).openapi({ description: "The channel that brought them." }),
    brought_by: words.openapi({
      description: "The friend who invited them, or the campaign; null where neither is known.",
    }),
    patch: z.union([z.object({ kind: z.enum(PATCH_KINDS), ends_month: words }).strict(), z.null()]).openapi({
      description: "The patch they wear that we did not supply, none among its kinds; null until they are asked.",
    }),
    step: z.enum(LEAD_STEPS).openapi({
      description:
        "new: nobody has answered them; trying: called, not reached; talking: reached, or they wrote and were answered; " +
        "booked: a visit is to come; deciding: consulted, no fit booked; lost: staff said so.",
    }),
    visit: z
      .union([z.object({ type: z.enum(VISIT_TYPES), starts_at: at }).strict(), z.null()])
      .openapi({ description: "Their next visit." }),
    tries: z.number().int().openapi({ description: "The calls unanswered since they were last reached." }),
    last: z
      .union([
        z
          .object({
            kind: z.enum(["contact", "wrote", "replied"]),
            at,
            way: z.union([z.enum(CONTACT_WAYS), z.null()]),
            outcome: z.union([z.enum(CONTACT_OUTCOMES), z.null()]),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The last time we were in touch: a contact logged, their message or our reply." }),
    next: z
      .union([
        z
          .object({
            at,
            why: z.enum(NEXT_REASONS),
            late: z.boolean(),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "When they are contacted next, and why: new, the first call to one who left their details; again, the call to " +
          "one who left them once more; null for nothing set, a visit booked, or one lost.",
      }),
    owner: words.openapi({ description: "Who in Growth has them, by e-mail; null while nobody does." }),
    lost: z.union([
      z
        .object({
          reason: z.string(),
          label: z.string().openapi({ description: "The reason's words." }),
          objection: words,
          at,
          try_on: z.union([z.iso.date(), z.null()]).openapi({ description: "India's day they are tried again." }),
        })
        .strict(),
      z.null(),
    ]),
    no_contact: z.boolean().openapi({
      description: "They asked us not to contact them, and have not agreed to it since, lost or not.",
    }),
    was_lost: z.union([z.object({ label: z.string(), objection: words }).strict(), z.null()]).openapi({
      description: "Why one tried again was lost, until the next contact with them is logged.",
    }),
    ...LEAD_NUMBER_STANDING,
  })
  .strict()
  .openapi("Lead");

/** What logging a contact needs beside the lead: what may be picked, and how an end is worked out. */
export const LeadChoicesSchema = z
  .object({
    cities: z.array(z.string()).openapi({ description: "The cities that may be set, in the console's order." }),
    lost_reasons: z.array(z.object({ code: z.string(), label: z.string() }).strict()),
    tries: z
      .number()
      .int()
      .openapi({ description: "After how many calls unanswered the console offers to mark one lost." }),
    months_worn: MonthsWornSchema,
  })
  .strict()
  .openapi("LeadChoices");

/** A lead lost, as staff say it. */
export const LostSchema = z
  .object({
    reason: z.string().min(1).max(64).openapi({ description: "One of `lost_reasons`, by its code." }),
    objection: z.string().trim().min(1).max(LOST_OBJECTION_MAX).optional(),
    try_on: z.iso.date().optional().openapi({
      description: "India's day to try them again, when they are a lead once more; left out, they are let go.",
    }),
    no_contact: z.boolean().optional().openapi({
      description: "They asked us not to contact them again: our messages stop, and they are on no list to call.",
    }),
  })
  .strict()
  .refine(({ try_on: tryOn, no_contact: noContact }) => tryOn === undefined || noContact !== true, {
    message: "someone not to be contacted is not tried again",
    path: ["try_on"],
  })
  .openapi("LostLead");

export const LeadLogItemSchema = z
  .object({
    id: z.string(),
    at,
    kind: z.enum(LEAD_LOG_KINDS),
    by: words.openapi({ description: "The member of staff, by e-mail; null for the lead's own." }),
    text: words.openapi({
      description: "The contact's note, the message, the chat's note, or a lost lead's objection.",
    }),
    wrote_on: z.union([z.enum(["whatsapp", "instagram"]), z.null()]).openapi({
      description: "Where a message or a reply was written; null for the rest.",
    }),
    way: z.union([z.enum(CONTACT_WAYS), z.null()]),
    outcome: z.union([z.enum(CONTACT_OUTCOMES), z.null()]),
    source: z
      .union([z.enum(["form", "tryon", "waitlist", "whatsapp", "phone", "instagram"]), z.null()])
      .openapi({ description: "How they reached us, for that alone." }),
    channel: z.union([z.enum(CHANNEL_CODES), z.null()]),
    campaign: words,
  })
  .strict()
  .openapi("LeadLogItem");
