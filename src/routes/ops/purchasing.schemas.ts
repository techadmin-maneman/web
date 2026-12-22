// What the purchase order routes answer (./purchasing.ts and its purchasing.*.ts): the orders, the suppliers and items
// to order, and what a printed order says of us.

import { z } from "@hono/zod-openapi";
import { json } from "../../http/openapi.ts";
import { ORDERS_SHOWN } from "../../domain/purchasing/purchase-orders.ts";
import { RECEIPT_IN_BOOKS } from "../../domain/books/in-books.ts";
import { PO_STATES } from "../../policy/purchasing.ts";
import { PLACE_KINDS } from "../../domain/inventory/stock-places.ts";

const Text = z.string();
const MaybeText = z.union([z.string(), z.null()]);

const OrdersSchema = z
  .object({
    orders: z.array(
      z
        .object({
          id: Text,
          number: z.number().int().openapi({ description: "Shown as PO-0001." }),
          supplier_id: Text,
          currency: Text,
          state: z.enum(PO_STATES),
          expected_on: z.union([z.iso.date(), z.null()]),
          note: MaybeText,
          delivery_place_id: Text.openapi({
            description: "The warehouse, hub or stockroom it is delivered to and received at, of delivery_places.",
          }),
          gst: z.number().int().openapi({ description: "The GST in the total." }),
          total: z.number().int().openapi({ description: "With GST, in the order's currency, its smallest unit." }),
          lines: z.array(
            z
              .object({
                id: Text,
                consumable_code: Text,
                quantity: z.number().int().openapi({ description: "In SKUs, as is received." }),
                sku_size: z.number().int().openapi({ description: "How many units one SKU held when drafted." }),
                unit_price: z.number().int().openapi({ description: "One SKU's, before GST." }),
                gst_percent: z.number().int(),
                received: z.number().int(),
                hair_system: z.boolean().openapi({ description: "Its pieces are checked against receipt_checks." }),
                their_code: MaybeText.openapi({
                  description: "The supplier's own code for it, which the order prints; null where they list none.",
                }),
                pack_size: z.union([z.number().int(), z.null()]).openapi({
                  description: "How many SKUs the supplier's pack holds; null once they no longer list the item.",
                }),
              })
              .strict(),
          ),
          drafted_by: Text,
          drafted_at: z.iso.datetime(),
          approved_by: MaybeText,
          approved_by_name: MaybeText,
          second_approved_by: MaybeText,
          sent_at: z.union([z.iso.datetime(), z.null()]),
          cancel_reason: MaybeText,
          needs_second_approval: z.boolean(),
          custom_order: z
            .object({
              id: Text,
              number: z.number().int(),
              person_id: MaybeText.openapi({ description: "Null, with the name, where the caller may not see them." }),
              person_name: MaybeText.openapi({ description: "The client's name; null once they are erased." }),
            })
            .strict()
            .nullable()
            .openapi({
              description: "The custom order this was drafted for, and its client; null for an order of stock.",
            }),
          receipts: z.array(
            z
              .object({
                id: Text,
                received_by: Text,
                received_at: z.iso.datetime(),
                supplier_invoice: MaybeText,
                books: z.enum(RECEIPT_IN_BOOKS).openapi({
                  description:
                    "Its bill in Books: made; refused by Books; waiting on a Books vendor the sync could not make " +
                    "for its supplier; or the next sync's to do.",
                }),
                books_refused: MaybeText.openapi({
                  description: "What Books said when it refused the bill; null unless books is refused.",
                }),
                lines: z.array(
                  z
                    .object({
                      po_line_id: Text,
                      received: z.number().int(),
                      damaged: z.number().int(),
                      qc_failed: z.number().int(),
                      lot_code: MaybeText,
                      expires_on: z.union([z.iso.date(), z.null()]),
                      landed_unit_paise: z.union([z.number().int(), z.null()]).openapi({
                        description: "What one cost landed, in paise; null to one who sees only their own places.",
                      }),
                    })
                    .strict(),
                ),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    more: z.boolean().openapi({
      description: `More than ${String(ORDERS_SHOWN)} orders: the open first, then the latest settled, the rest left out.`,
    }),
    suppliers: z
      .array(
        z
          .object({
            id: Text,
            name: Text,
            currency: Text,
            payment_terms_days: z.number().int(),
            items: z.array(
              z
                .object({
                  consumable_code: Text,
                  unit_price: z.union([z.number().int(), z.null()]).openapi({
                    description: "Null until filled in; an order refuses the item until it is.",
                  }),
                  gst_percent: z.number().int().openapi({ description: "Nought where the supplier charges none." }),
                  pack_size: z.number().int(),
                  minimum_order: z.number().int(),
                  lead_time_days: z.union([z.number().int(), z.null()]),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .openapi({
        description:
          "Every supplier, retired ones too, so an order names its supplier; only active ones are drafted to.",
      }),
    consumables: z.array(
      z
        .object({
          code: Text,
          name: Text,
          unit: Text,
          sku: Text,
          sku_size: z.number().int(),
          sku_cost: z.number().int().nullable().openapi({
            description:
              "What one SKU costs us, in paise; null for one who reads only their own places, whom costs are not shown.",
          }),
        })
        .strict(),
    ),
    delivery_places: z
      .array(
        z
          .object({
            id: Text,
            kind: z.enum(PLACE_KINDS),
            name: Text,
            active: z.boolean(),
            delivery_address: MaybeText.openapi({
              description:
                "A hub's or stockroom's, as the order prints it; null for the warehouse, whose is deliver_to.",
            }),
          })
          .strict(),
      )
      .openapi({
        description:
          "The warehouse, hubs and stockrooms within reach, in the tree's order: an order is delivered to the warehouse or an open one with an address.",
      }),
    acts_at: z.array(Text).nullable().openapi({
      description:
        "The places where the caller may receive an order or change where it goes, by id; null for every place.",
    }),
    second_approval_above_rupees: z.number().int(),
    receipt_checks: z.array(z.object({ id: z.string(), name: z.string() }).strict()).openapi({
      description: "The points ops check a hair system against as it arrives, in order.",
    }),
    letterhead: z
      .object({ legal_name: Text, registered_office: MaybeText, cin: MaybeText, gstin: MaybeText, deliver_to: Text })
      .strict()
      .nullable()
      .openapi({ description: "What a printed order says of us; null until ops set it." }),
  })
  .strict()
  .openapi("PurchaseOrders");

export const ORDERS = { description: "The purchase orders", ...json(OrdersSchema) };
