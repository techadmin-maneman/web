// What the visit held costs, on Review: its price as rows that add up to Pay, with its discount code; or, with no rows to
// show, a fact: free, covered by a free service visit, or what a move keeps. Every figure is the hold's own.

import { DescriptionList, Fact } from "@maneman/ui/DescriptionList";
import { typeLook } from "@maneman/ui/type";
import { rupees } from "@maneman/web-kit/money";
import type { Hold, MoveTerms } from "../../api.ts";
import { booking } from "../../content.ts";
import { priceFigures } from "../../lib/money.ts";
import styles from "../booking.module.css";
import { carriedOver } from "../late-change.ts";
import { advanceRows, PriceTable, type CodeRow, type PriceRow } from "../PriceTable.tsx";
import { OneVisitPayment } from "./OneVisitPayment.tsx";

const copy = booking.pay;
const names = booking.priceTable;

/** What the code takes off, below zero, with GST; null for none. */
const codeOff = ({ discount, price }: Hold): { code: string; amount: number } | null =>
  discount === null ? null : { code: discount.code, amount: price.amount - (discount.list_price ?? price).amount };

/** Free, or covered: each part and the whole, with nothing to pay. */
function Covered({ hold, credit }: { hold: Hold; credit: NonNullable<Hold["credit"]> }) {
  const parts = hold.add_ons.length === 0 ? [] : [hold.service.name, ...hold.add_ons.map((addOn) => addOn.name)];
  return (
    <>
      {parts.map((name) => (
        <Fact key={name} term={name} details={copy.free} />
      ))}
      <Fact term={copy.credit.used} details={copy.credit.remaining(credit.remaining)} />
      <Fact
        lines
        term={copy.total}
        details={
          <>
            <s className={styles.was}>{rupees(hold.price.amount)}</s>
            <strong className={typeLook("body", styles.amount)}>{copy.credit.zero}</strong>
          </>
        }
      />
    </>
  );
}

/** The visit's own rows, before any code: a fit's two parts, or the visit by its name beside its add-ons; none by itself. */
function visitRows(hold: Hold): readonly PriceRow[] {
  const { list_parts: parts, add_ons: addOns } = hold;
  const added = addOns.map(({ code, name, price }) => ({ key: code, name, amount: price.amount }));
  if (parts !== null) {
    return [
      { key: "hair-patch", name: names.hairPatch, amount: parts.hair_system.amount },
      { key: "service-visit", name: names.serviceVisit, amount: parts.service_visit.amount },
      ...added,
    ];
  }
  if (added.length === 0) return [];
  const own = added.reduce((left, { amount }) => left - amount, hold.total - (codeOff(hold)?.amount ?? 0));
  return [{ key: "visit", name: hold.service.name, amount: own }, ...added];
}

export function ReviewPrice({
  hold,
  moving,
  code,
}: {
  hold: Hold;
  /** The visit moved in its place, as the hold moves it; undefined for any other. */
  moving: MoveTerms | undefined;
  /** The way to put a code on or take it off; undefined where none can be. */
  code: Omit<CodeRow, "applied"> | undefined;
}) {
  const facts = (fact: React.ReactNode) => <DescriptionList className={styles.facts}>{fact}</DescriptionList>;
  if (hold.one_visit) return facts(<OneVisitPayment />);
  if (hold.credit !== null) return facts(<Covered hold={hold} credit={hold.credit} />);
  const applied = codeOff(hold);
  const kept = moving === undefined ? null : carriedOver(moving);
  if (hold.price.amount === 0 && applied === null && hold.advance === null) {
    return facts(<Fact term={kept === null ? copy.total : copy.payment} details={kept ?? copy.free} />);
  }
  // A code a late move carries is not to be taken off, so it is a row as any other.
  const carried =
    code === undefined && applied !== null ? [{ key: "code", name: applied.code, amount: applied.amount }] : [];
  return (
    <div className={styles.facts}>
      <PriceTable
        size="review"
        rows={moving === undefined ? [...visitRows(hold), ...carried] : []}
        code={code === undefined ? undefined : { ...code, applied }}
        total={hold.total}
        after={advanceRows(hold)}
        toPay={hold.advance === null ? undefined : hold.price.amount}
        note={priceFigures(hold.price).split}
      />
    </div>
  );
}
