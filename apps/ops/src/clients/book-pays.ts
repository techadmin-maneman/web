// What Book a visit's foot (./BookVisit.tsx) says is paid, in lines: the visit's price with the add-ons ticked, or, for
// a first fit after a paid advance, its price, the advance and the balance (docs/decisions/0432-an-advance-on-the-fit.md).

import { rupees } from "@maneman/web-kit/money";
import type { VisitAvailability } from "../api.ts";
import { copy, type Choice } from "./book-slot.ts";

/** How the visit is paid, in lines, the first after what it replaces. */
export function payLines(
  choice: Choice,
  offered: VisitAvailability,
  paid: Parameters<typeof paidBy>[2],
  replaces: string,
): readonly string[] {
  const [first = "", ...rest] = paidBy(choice, offered, paid);
  return [replaces + first, ...rest];
}

/** What the foot says is paid, in lines: each add-on ticked adds its price to the visit's. */
function paidBy(
  choice: Choice,
  offered: VisitAvailability,
  { covered, addOns }: { covered: boolean; addOns: readonly string[] },
): readonly string[] {
  if (covered) return [copy.pays.covered];
  if (choice === "one_visit") return [copy.pays.oneVisit];
  if (offered.pays === "credit") return [copy.pays.credit(offered.credits - 1)];
  if (offered.pays === "nothing") return [copy.pays.nothing];
  const visit = offered.services.find((service) => service.tier === offered.service.tier)?.price.amount ?? 0;
  const added = offered.add_ons.filter((addOn) => addOns.includes(addOn.code));
  const price = added.reduce((sum, addOn) => sum + addOn.price.amount, visit);
  if (offered.advance !== null) return advanceLines(offered.pays, price, offered.advance);
  return [offered.pays === "at_visit" ? copy.pays.atVisit(rupees(price)) : copy.pays.link(rupees(price))];
}

/** A first fit after a paid advance: its price, the advance, and the balance still to pay. */
function advanceLines(pays: VisitAvailability["pays"], price: number, advance: number): readonly string[] {
  const balance = rupees(Math.max(0, price - advance));
  return [
    copy.pays.withGst(rupees(price)),
    copy.pays.advancePaid(rupees(advance)),
    pays === "at_visit" ? copy.pays.balanceAtVisit(balance) : copy.pays.balance(balance),
  ];
}
