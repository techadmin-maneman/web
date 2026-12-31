// The cron's job for refunds the system owes (docs/decisions/0100-a-refund-is-made-once.md).

import { oweLeftAdvances } from "../domain/money/advance-links.ts";
import { settleOwedRefunds } from "../domain/money/cancel-refunds.ts";
import { settleDroppedOrders, tellOfWaitingDropped } from "../domain/money/dropped-orders.ts";
import { settleRefundsOwed, tellOfWaitingRefunds } from "../domain/money/refunds-owed.ts";
import { settleOwedNoShowRefunds } from "../domain/no-shows/after-a-ruling.ts";
import type { CronContext } from "./cron.ts";

/**
 * Refunds a request owed and did not settle: a cancel's, a no-show ruling's, then an add-on's, an advance's and a
 * close's, then of a payment made on an order let go. Finance are told of any still waiting after an hour.
 */
export async function cancelRefundsJob({ env, deps, log, budget }: CronContext): Promise<void> {
  const settled = await settleOwedRefunds(env.DB, { ...deps, budget, log }, deps.now());
  if (settled > 0) log.warn("cancel_refunds_settled", { count: settled });
  const noShows = await settleOwedNoShowRefunds(env.DB, { ...deps, budget, log }, deps.now());
  if (noShows > 0) log.warn("no_show_refunds_settled", { count: noShows });
  await oweLeftAdvances(env.DB, deps.now());
  const owed = await settleRefundsOwed(env.DB, { ...deps, budget, log }, deps.now());
  if (owed > 0) log.warn("refunds_owed_settled", { count: owed });
  const dropped = await settleDroppedOrders(env.DB, { ...deps, budget, log }, deps.now());
  if (dropped > 0) log.warn("dropped_orders_settled", { count: dropped });
  const waiting =
    (await tellOfWaitingRefunds(env.DB, deps.alertOnce, deps.now())) +
    (await tellOfWaitingDropped(env.DB, deps.alertOnce, deps.now()));
  if (waiting > 0) log.warn("refunds_waiting", { count: waiting });
}
