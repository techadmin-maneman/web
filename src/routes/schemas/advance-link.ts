// What an advance link would ask for, and what sending one came to, as the console and the technician's app are told
// them (docs/decisions/0429-an-advance-on-the-fit.md).

import { z } from "@hono/zod-openapi";
import type { AdvanceQuote } from "../../domain/money/advance-links.ts";

/** What sending an advance came to, as the console and the technician's app are told it. */
export const AdvanceSentSchema = z
  .object({
    outcome: z.enum(["sent", "no_system", "open", "unpriced"]).openapi({
      description:
        "sent: Razorpay made the link and it went to the client, for the amount; no_system: the client has no hair " +
        "system recommended, so nothing was sent; open: another advance link of theirs is open, or paid and not " +
        "refunded; unpriced: the recommended hair system has no price today.",
    }),
    amount: z.number().int().nullable().openapi({
      description: "In paise, with GST: the share in Settings of the fit's price today. Null when nothing was sent.",
    }),
  })
  .strict()
  .openapi("AdvanceSent");

/** What an advance link sent now would ask for, or why none can be. */
export const AdvanceOfferSchema = z
  .object({
    state: z.enum(["ready", "no_system", "unpriced"]).openapi({
      description:
        "ready: one can be sent, for the amount; no_system: no hair system is recommended yet; unpriced: the one " +
        "recommended has no price today.",
    }),
    hair_system: z
      .string()
      .nullable()
      .openapi({ description: "The recommended hair system's name; null when not ready, or no longer sold." }),
    price: z.number().int().nullable().openapi({ description: "In paise, with GST: its fit price today." }),
    share_percent: z.number().int().nullable().openapi({ description: "The share of the price in Settings." }),
    amount: z.number().int().nullable().openapi({ description: "In paise, with GST: what the link would ask for." }),
    hours: z.number().int().nullable().openapi({ description: "How long the link would stay open." }),
  })
  .strict()
  .openapi("AdvanceOffer");

/** The offer of a quote; null while one of the client's advances is held, so none may be sent. */
export function advanceOfferOf(quote: AdvanceQuote) {
  if (quote.kind === "open") return null;
  if (quote.kind !== "quote") {
    return { state: quote.kind, hair_system: null, price: null, share_percent: null, amount: null, hours: null };
  }
  return {
    state: "ready" as const,
    hair_system: quote.name,
    price: quote.price.amount,
    share_percent: quote.percent,
    amount: quote.amount,
    hours: quote.hours,
  };
}
