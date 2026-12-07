// What the technician's kit routes answer (./kit.schemas.ts): the kit as it now stands.

import type { Context } from "hono";
import { comingTo, deliveriesTo } from "../../domain/inventory/kit-deliveries.ts";
import { openRequestOf, requestable, type KitRequest } from "../../domain/inventory/kit-requests.ts";
import { weekAheadOf, weekVisitsOf } from "../../domain/inventory/kit-week.ts";
import { kitView, type KitView } from "../../domain/inventory/kit.ts";
import { toolsWith } from "../../domain/inventory/tools.ts";
import type { AppEnv } from "../../http/context.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { checkBy, isHeldTool } from "../../policy/tools.ts";

const inSkus = (item: { readonly unit: string; readonly sku: string; readonly skuSize: number }) => ({
  unit: item.unit,
  sku: item.sku,
  sku_size: item.skuSize,
});

/** What the kit holds of each item, a lot to use first marked as ops are warned of it. */
const heldJson = (held: KitView["held"], useFirst: (expiresOn: string | null) => boolean) =>
  held.map((item) => ({
    code: item.code,
    name: item.name,
    ...inSkus(item),
    quantity: item.quantity,
    low: item.low,
    ops_told: item.opsTold,
    usable: item.usable,
    hair_system: item.hairSystem,
    lots: item.lots.map((lot) => ({
      lot_code: lot.lotCode,
      expires_on: lot.expiresOn,
      quantity: lot.quantity,
      use_first: useFirst(lot.expiresOn),
      recalled: lot.recalled,
    })),
    units: item.units.map((unit) => ({ code: unit.code, lot_code: unit.lotCode, expires_on: unit.expiresOn })),
  }));

/** The technician's open request. */
const askedJson = ({ id, requestedAt, reason, note, items }: KitRequest) => ({
  id,
  asked_at: requestedAt,
  reason,
  note,
  items: items.map((item) => ({ code: item.code, name: item.name, ...inSkus(item), quantity: item.quantity })),
});

export async function kitAnswer(c: Context<AppEnv>, kit: string) {
  const today = indiaDate(c.var.deps.now());
  const [view, { stockWatch }, asked, deliveries, coming, tools, items] = await Promise.all([
    kitView(c.env.DB, kit, today),
    opsInputs(c),
    openRequestOf(c.env.DB, kit),
    deliveriesTo(c.env.DB, kit),
    comingTo(c.env.DB, kit),
    toolsWith(c.env.DB, kit),
    requestable(c.env.DB, kit, today),
  ]);
  const [forecast, week] = await Promise.all([
    weekAheadOf(c.env.DB, kit, today, view),
    weekVisitsOf(c.env.DB, kit, today, view),
  ]);
  const warnedBy = addDays(today, stockWatch.expiry_warning_days);
  const onItsWay = new Map(coming.map((each) => [each.code, each.quantity]));
  const useFirst = (expiresOn: string | null) => expiresOn !== null && expiresOn >= today && expiresOn <= warnedBy;
  return {
    held: heldJson(view.held, useFirst),
    coming: view.coming.map((each) => ({
      id: each.id,
      code: each.code,
      name: each.name,
      ...inSkus(each),
      quantity: each.quantity,
      from: each.from,
      sent_at: each.sentAt,
      units: [...each.units],
    })),
    returned: view.returned.map((piece) => ({
      piece_code: piece.pieceCode,
      returned_at: piece.returnedAt,
      reason: piece.reason,
    })),
    forecast: forecast.map((item) => ({
      code: item.code,
      name: item.name,
      ...inSkus(item),
      need: item.need,
      have: item.have,
      coming: onItsWay.get(item.code) ?? 0,
    })),
    visits: week.visits,
    pieces: week.pieces.map((item) => ({ ...item })),
    asked: asked === null ? null : askedJson(asked),
    deliveries: deliveries.map(({ id, kind, sentAt, lines }) => ({
      id,
      kind,
      sent_at: sentAt,
      lines: lines.map(({ transferId, ...line }) => ({ transfer_id: transferId, ...line })),
    })),
    tools: tools.flatMap(({ code, label, name, status }) =>
      isHeldTool(status) ? [{ code, label, name, status }] : [],
    ),
    check_by: checkBy(tools, today),
    items: items.map((item) => ({
      code: item.code,
      name: item.name,
      ...inSkus(item),
      tool: item.tool,
      held: item.held,
    })),
    today,
  };
}

/** Who writes, where a technician does. */
export const writtenBy = (c: Context<AppEnv>, technicianId: string) =>
  ({
    actor: { kind: "technician", id: technicianId },
    requestId: c.var.requestId,
    now: c.var.deps.now(),
  }) as const;
