// What a visit's price is made of, as rows that add up to what is paid: its parts, a discount code with the way to put
// one on or take it off, the total, and what is left once an advance is off it. Every figure is the caller's; none is
// worked out here. A real table, so each amount is read out with its name.

import { ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { IconButton } from "@maneman/ui/IconButton";
import { typeLook } from "@maneman/ui/type";
import { rupees } from "@maneman/web-kit/money";
import type { ReactNode } from "react";
import { booking } from "../content.ts";
import styles from "./price-table.module.css";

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
  readonly busy: boolean;
  readonly onAdd: () => void;
  readonly onRemove: () => void;
}

function Row({ name, className, children }: { name: ReactNode; className?: string | undefined; children: ReactNode }) {
  return (
    <tr className={className}>
      <th scope="row" className={typeLook("body", styles.name)}>
        {name}
      </th>
      <td className={typeLook("body", styles.amount)}>{children}</td>
    </tr>
  );
}

function Code({ row }: { row: CodeRow }) {
  if (row.applied === null) {
    return (
      <Row name={copy.code}>
        <Button variant="secondary" size="small" disabled={row.busy} aria-label={copy.addCode} onClick={row.onAdd}>
          {copy.add}
        </Button>
      </Row>
    );
  }
  const cross = <IconButton d={ICONS.cross} label={copy.removeCode} disabled={row.busy} onClick={row.onRemove} />;
  return (
    <Row
      name={
        <span className={styles.code}>
          {row.applied.code}
          {cross}
        </span>
      }
    >
      {rupees(row.applied.amount)}
    </Row>
  );
}

export function PriceTable({
  rows,
  code,
  total,
  after = [],
  toPay,
}: {
  readonly rows: readonly PriceRow[];
  /** Left out where no code can be used. */
  readonly code?: CodeRow | undefined;
  readonly total: number;
  /** Beneath the total: an advance. */
  readonly after?: readonly PriceRow[];
  /** What is left to pay, where it is not the total. */
  readonly toPay?: number | undefined;
}) {
  const lines = (each: readonly PriceRow[]) =>
    each.map(({ key, name, amount }) => (
      <Row key={key} name={name}>
        {rupees(amount)}
      </Row>
    ));
  return (
    <table className={styles.table} aria-label={copy.label}>
      <tbody>
        {lines(rows)}
        {code !== undefined && <Code row={code} />}
        <Row name={copy.total} className={toPay === undefined ? styles.last : styles.total}>
          {rupees(total)}
        </Row>
        {lines(after)}
        {toPay !== undefined && (
          <Row name={copy.toPay} className={styles.last}>
            {rupees(toPay)}
          </Row>
        )}
      </tbody>
    </table>
  );
}
