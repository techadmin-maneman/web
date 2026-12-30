// What a visit's price is made of, as rows that add up to what is paid: its parts, a discount code with the way to put
// one on or take it off, the total, and what is left once an advance is off it. Every figure is the caller's; none is
// worked out here. A real table, so each amount is read out with its name.

import { ICONS } from "@maneman/brand/icons";
import { isFocusLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { IconButton } from "@maneman/ui/IconButton";
import { FIGURE, Table } from "@maneman/ui/Table";
import { typeLook } from "@maneman/ui/type";
import { rupees } from "@maneman/web-kit/money";
import { useLayoutEffect, useRef, type ReactNode } from "react";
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
  /** Being taken off. */
  readonly removing: boolean;
  /** Not to be changed now: something else is on its way. */
  readonly held: boolean;
  readonly onAdd: () => void;
  readonly onRemove: () => void;
}

/** A line; the total with more beneath it; or the last of them all, larger. */
type RowLook = "line" | "total" | "last";

/** Drawn as blocks where they are narrow, a row and its cells are none to Safari's VoiceOver unless they say so. */
function Row({ name, look = "line", children }: { name: ReactNode; look?: RowLook; children: ReactNode }) {
  const type = look === "line" ? "body" : "card";
  return (
    <tr role="row" className={styles[look]}>
      <th role="rowheader" scope="row" className={typeLook(type, styles.name)}>
        {name}
      </th>
      {/* eslint-disable-next-line jsx-a11y-x/no-interactive-element-to-noninteractive-role -- the role it has already */}
      <td role="cell" className={typeLook(type, classes(FIGURE, styles.amount))}>
        {children}
      </td>
    </tr>
  );
}

/** The code's row. Where its button gives way to the other, the keyboard that was on it goes to the one that came. */
function Code({ row }: { row: CodeRow }) {
  const button = useRef<HTMLButtonElement>(null);
  const code = row.applied?.code ?? null;
  const before = useRef(code);
  useLayoutEffect(() => {
    if (before.current === code) return;
    before.current = code;
    if (isFocusLost()) button.current?.focus({ preventScroll: true });
  }, [code]);
  if (row.applied === null) {
    return (
      <Row name={copy.code}>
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
      </Row>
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
    <Row
      name={
        <span className={styles.code}>
          {code}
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
    <Table plain className={styles.table} label={copy.label}>
      <tbody>
        {lines(rows)}
        {code !== undefined && <Code row={code} />}
        <Row name={copy.total} look={toPay === undefined ? "last" : "total"}>
          {rupees(total)}
        </Row>
        {lines(after)}
        {toPay !== undefined && (
          <Row name={copy.toPay} look="last">
            {rupees(toPay)}
          </Row>
        )}
      </tbody>
    </Table>
  );
}
