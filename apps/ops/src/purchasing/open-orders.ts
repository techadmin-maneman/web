// Which purchase orders and claims are still open, and which orders are late, as Purchasing and the Suppliers list say it.

import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import type { Claim, Order } from "./types.ts";

type State = Order["state"];

const SETTLED: ReadonlySet<State> = new Set<State>(["received", "closed", "cancelled"]);
const AWAITED: ReadonlySet<State> = new Set<State>(["sent", "part_received"]);

/** Whether an order is still to be approved, sent or received. */
export const isOpen = (order: Order): boolean => !SETTLED.has(order.state);

/** Whether an order is with its supplier, some or all of it still to come. */
export const isAwaited = (order: Order): boolean => AWAITED.has(order.state);

/** Whether a claim still waits on a step: drafted, or sent and not yet answered. */
export const isOpenClaim = ({ state }: Claim): boolean => state === "drafted" || state === "sent";

/** Whether an order with its supplier is past the day it was expected: one not sent yet is never late. */
export const isLate = (order: Order): boolean =>
  isAwaited(order) && order.expected_on !== null && order.expected_on < todayInIndia(apiNow());
