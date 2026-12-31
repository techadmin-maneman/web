// What a visit's price is made of, as rows that add up to what is paid: its parts, a discount code with the way to put
// one on or take it off, the total, and what is left once an advance is off it. Every figure is the caller's; none is
// worked out here.

import { ICONS } from "@maneman/brand/icons";
import { isFocusLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { IconButton } from "@maneman/ui/IconButton";
import { PriceLine, PriceRows } from "@maneman/ui/PriceRows";
import { apiNow } from "@maneman/web-kit/clock";
import { listDate, yearInIndia } from "@maneman/web-kit/dates";
import { rupees } from "@maneman/web-kit/money";
import { useLayoutEffect, useRef } from "react";
import { booking } from "../content.ts";

const copy = booking.priceTable;

/** One line: its name, and its amount in paise, below zero for what comes off. */
export interface PriceRow {
  readonly key: string;
  readonly name: string;
  readonly amount: number;
}

/** The code's row: the one on it and what it takes off, or none and the way to add one. */
export interface CodeRow {
  readonly applied: { readonly code: string; readonly amount: number } | null;
  /** One is being typed, in a sheet over the row. */
  readonly typing: boolean;
  /** Being taken off. */
  readonly removing: boolean;
  /** Not to be changed now: something else is on its way. */
  readonly held: boolean;
  readonly onAdd: () => void;
  readonly onRemove: () => void;
}

/** The advance they paid, as what it takes off, by its day where that is known. */
export function advanceRows({
  advance,
  advance_paid_on: day,
}: {
  readonly advance: number | null;
  readonly advance_paid_on: string | null;
}): readonly PriceRow[] {
  if (advance === null) return [];
  const paidOn = day ? listDate(day, yearInIndia(apiNow())) : null;
  return [{ key: "advance", name: copy.advance(paidOn), amount: -advance }];
}

/**
 * The code's row. Where its button gives way to the other, the keyboard that was on it, or comes back to it as the sheet
 * closes, goes to the one that came.
 */
function Code({ row, quiet }: { row: CodeRow; quiet: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const code = row.applied?.code ?? null;
  const { typing } = row;
  const before = useRef({ code, typing });
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { code, typing };
    const hasChanged = was.code !== code || (was.typing && !typing);
    if (hasChanged && isFocusLost()) button.current?.focus({ preventScroll: true });
  }, [code, typing]);
  if (row.applied === null) {
    return (
      <PriceLine name={copy.code} quiet={quiet}>
        <Button
          ref={button}
          variant="secondary"
          size="small"
          settling={row.held}
          aria-label={copy.addCode}
          onClick={row.onAdd}
        >
          {copy.add}
        </Button>
      </PriceLine>
    );
  }
  const cross = (
    <IconButton
      ref={button}
      d={ICONS.cross}
      label={copy.removeCode}
      busy={row.removing}
      settling={row.held}
      onClick={row.onRemove}
    />
  );
  return (
    <PriceLine name={code} beside={cross}>
      {rupees(row.applied.amount)}
    </PriceLine>
  );
}

export function PriceTable({
  rows,
  code,
  total,
  after = [],
  toPay,
  note = null,
  size,
}: {
  readonly rows: readonly PriceRow[];
  /** Left out where no code can be used. */
  readonly code?: CodeRow | undefined;
  readonly total: number;
  /** Beneath the total: an advance. */
  readonly after?: readonly PriceRow[];
  /** What is left to pay, where it is not the total. */
  readonly toPay?: number | undefined;
  /** Under the last amount: its GST split. */
  readonly note?: string | null;
  /** `review`: over a button that says the amount again. */
  readonly size?: "review";
}) {
  const last = size === "review" ? "sum" : "last";
  const lines = (each: readonly PriceRow[]) =>
    each.map(({ key, name, amount }) => (
      <PriceLine key={key} name={name}>
        {rupees(amount)}
      </PriceLine>
    ));
  return (
    <PriceRows label={copy.label}>
      {lines(rows)}
      {code !== undefined && <Code row={code} quiet={size === "review"} />}
      <PriceLine name={copy.total} look={toPay === undefined ? last : "total"} note={toPay === undefined ? note : null}>
        {rupees(total)}
      </PriceLine>
      {lines(after)}
      {toPay !== undefined && (
        <PriceLine name={copy.toPay} look={last} note={note}>
          {rupees(toPay)}
        </PriceLine>
      )}
    </PriceRows>
  );
}
