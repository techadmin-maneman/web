// One supplier's claims, as its own page lists them: Purchasing's claims without the Supplier column, each claim's order
// beneath its item, and its number opening it on Purchasing, where its next step is taken.

import { BooksState } from "../lib/BooksBadge.tsx";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { RowHead } from "@maneman/ui/RowHead";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { rowPath } from "@maneman/ui/target";
import { textLinkLook } from "@maneman/ui/TextLink";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { firstShown } from "@maneman/ui/words";
import { indiaDate } from "@maneman/web-kit/dates";
import { inCurrency } from "@maneman/web-kit/money";
import { plainDate } from "@maneman/web-kit/plain-date";
import { purchasing as copy } from "../content/purchasing.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { booksOf, isOn, standingOf, worthOf } from "./Claims.tsx";
import { inEachCurrency, leavesSomeOut, standingOnes } from "./totals.ts";
import type { Claim, SupplierClaims } from "./types.ts";
import styles from "./purchasing.module.css";

/** The day drafted, a column of its own where there is room, else beneath the claim's number. */
const DRAFTED = "early";

/** Then why it was made, beneath what it is for, as on Purchasing. */
const REASON = "second";

function columns(): readonly Column<Claim>[] {
  const [number, , item, reason, status, books, drafted, value] = copy.claims.columns;
  return [
    { label: number, sort: (claim) => claim.number, width: "short" },
    { label: item, sort: (claim) => claim.name },
    {
      label: reason,
      sort: (claim) => copy.claims.reasons[claim.reason],
      choice: (claim) => copy.claims.reasons[claim.reason],
      givesWay: REASON,
    },
    { label: status, sort: standingOf, choice: standingOf, width: "short" },
    { label: books, sort: booksOf, choice: booksOf },
    {
      label: drafted,
      sort: (claim) => claim.drafted_at,
      day: (claim) => indiaDate(claim.drafted_at),
      width: "short",
      givesWay: DRAFTED,
    },
    {
      label: value,
      sort: worthOf,
      total: (rows) =>
        inEachCurrency(standingOnes(rows, isOn).map((claim) => ({ amount: worthOf(claim), currency: claim.currency }))),
      figure: true,
      width: "amount",
    },
  ];
}

function ClaimRow({ claim }: { claim: Claim }) {
  return (
    <tr>
      <RowHead>
        <OpsLink className={textLinkLook({ compact: true })} to={rowPath("/purchasing", "claim", claim.id)}>
          {copy.claims.number(claim.number)}
        </OpsLink>
        <CellDetail once={DRAFTED}>{plainDate(indiaDate(claim.drafted_at))}</CellDetail>
      </RowHead>
      <td>
        {copy.claims.item(claim.name, claim.quantity, claim.piece_code)}
        <CellDetail>{copy.claims.from(copy.number(claim.order_number))}</CellDetail>
        <CellDetail once={REASON}>{copy.claims.reasons[claim.reason]}</CellDetail>
      </td>
      <td className={givesWay(REASON)}>{copy.claims.reasons[claim.reason]}</td>
      <td>{standingOf(claim)}</td>
      <td>
        <BooksState books={claim.books} />
      </td>
      <td className={givesWay(DRAFTED)}>{plainDate(indiaDate(claim.drafted_at))}</td>
      <td className={FIGURE}>{inCurrency(worthOf(claim), claim.currency)}</td>
    </tr>
  );
}

/** The claims, open ones first, labelled by the panel `labelledBy` names. */
export function SupplierClaimsTable({ claims, labelledBy }: { claims: SupplierClaims; labelledBy: string }) {
  const view = useTableView(claims.claims, columns(), {
    search: (claim) => `${copy.claims.number(claim.number)} ${claim.name}`,
  });
  if (claims.claims.length === 0) return <EmptyState look="panel" line={copy.claims.none} />;
  return (
    <>
      {claims.more && <Note>{firstShown(claims.claims.length)}</Note>}
      <Narrowing view={view} label={copy.claims.find} />
      <TableScroll labelledBy={labelledBy}>
        <Table className={styles.claims}>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((claim) => (
              <ClaimRow key={claim.id} claim={claim} />
            ))}
          </tbody>
          {/* Of the whole list only: a total of one cut short would leave the rest out. */}
          {!claims.more && (
            <TableTotal view={view} label={leavesSomeOut(view.matched, isOn) ? copy.claims.totalOn : undefined} />
          )}
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}
