// Stock · Expiring (docs/decisions/0159-stock-views-and-expiry.md): every lot within reach that expires within ops'
// warning days (`stock_watch`), or has, soonest first, with where it is and how much is there. The morning alert says the same
// in the chat; here ops act on it, moving the stock or writing it off by its lot.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { Note } from "@maneman/ui/Note";
import { Badge } from "@maneman/ui/Badge";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import { listDate } from "@maneman/web-kit/dates";
import type { Stock } from "../api.ts";
import { stockViews } from "../content/stock-views.ts";
import { placeName } from "./StockForm.tsx";
import styles from "./stock.module.css";
import { RowHead } from "@maneman/ui/RowHead";
import { EmptyState } from "@maneman/ui/EmptyState";

/** The lots that expire by the warning's end, soonest first, each where it is held. */
export function expiringLots(stock: Stock) {
  const until = new Date(Date.parse(`${stock.today}T00:00:00Z`) + stock.expiry_warning_days * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return stock.holdings
    .flatMap((holding) =>
      holding.lots.map((lot) => ({ ...lot, code: holding.consumable_code, place: holding.place_id })),
    )
    .filter((lot) => lot.expires_on !== null && lot.expires_on <= until)
    .sort((a, b) => (a.expires_on ?? "").localeCompare(b.expires_on ?? ""));
}

type ExpiringLot = ReturnType<typeof expiringLots>[number];

function ExpiringTable({ stock }: { stock: Stock }) {
  const words = stockViews.expiring;
  const nameOf = (lot: ExpiringLot) => stock.consumables.find((each) => each.code === lot.code)?.name ?? lot.code;
  const [item, lotHead, where, left, expires] = words.columns;
  const view = useTableView(
    expiringLots(stock),
    [
      { label: item, sort: nameOf, choice: nameOf },
      { label: lotHead, sort: (lot: ExpiringLot) => lot.lot_code, width: "short" },
      {
        label: where,
        sort: (lot: ExpiringLot) => placeName(stock, lot.place),
        choice: (lot: ExpiringLot) => placeName(stock, lot.place),
        width: "amount",
      },
      { label: left, sort: (lot: ExpiringLot) => lot.quantity, figure: true, width: "count" },
      { label: expires, sort: (lot: ExpiringLot) => lot.expires_on ?? "", width: "short" },
    ],
    { search: (lot) => `${nameOf(lot)} ${lot.lot_code} ${placeName(stock, lot.place)}` },
  );
  return (
    <>
      <Narrowing view={view} label={words.find} />
      <TableScroll labelledBy="stock-expiring">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((lot) => {
              const consumable = stock.consumables.find((each) => each.code === lot.code);
              const expired = (lot.expires_on ?? "") < stock.today;
              return (
                <tr key={`${lot.id}/${lot.place}`}>
                  <RowHead>{keptWhole(nameOf(lot))}</RowHead>
                  <td>{lot.lot_code}</td>
                  <td>{placeName(stock, lot.place)}</td>
                  <td className={FIGURE}>
                    {lot.quantity} {consumable?.unit ?? ""}
                  </td>
                  <td>
                    {/* The day as a pill, as the redesign draws it: brass ahead, the error's red and Expired once past. */}
                    <Badge tone={expired ? "error" : "attention"}>
                      {listDate(lot.expires_on ?? stock.today, Number(stock.today.slice(0, 4)))}
                    </Badge>
                    {expired && (
                      <Badge tone="error" className={styles.state}>
                        {words.expired}
                      </Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

export function Expiring({ stock }: { stock: Stock }) {
  const words = stockViews.expiring;
  return (
    <Panel titleId="stock-expiring" title={words.title}>
      {expiringLots(stock).length === 0 ? (
        <EmptyState look="panel" line={words.none(stock.expiry_warning_days)} />
      ) : (
        <>
          <Note>{words.within(stock.expiry_warning_days)}</Note>
          <ExpiringTable stock={stock} />
        </>
      )}
    </Panel>
  );
}
