// Stock · Next four weeks (docs/decisions/0160-demand-and-opening-counts.md): what the visits booked are expected to
// use, by city, beside what each city holds, a shortfall marked; and the fits whose hair system is not in their city,
// each a link to its visit's day on the board. Nothing here blocks a booking.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Badge } from "@maneman/ui/Badge";
import { Panel } from "@maneman/ui/Panel";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Loaded } from "@maneman/ui/useLoad";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { amountOf, skusFor, skusOf, type Sku } from "@maneman/web-kit/figures";
import { type Stock, type StockDemand } from "../api.ts";
import { stockViews } from "../content/stock-views.ts";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import styles from "./demand.module.css";
import { skuOf } from "./holdings.ts";
import { RowHead } from "@maneman/ui/RowHead";

type DemandRow = Success<paths["/api/stock/demand"]["get"]>["demand"][number];
type KitShort = Success<paths["/api/stock/demand"]["get"]>["kits_short"][number];

/** A technician by their first name, as the redesign names who to send to. */
const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;

/**
 * A row's state: each kit short of the item for its technician's visits already allotted, named, and the city short
 * over the four weeks; Enough where neither is
 * (docs/decisions/0308-the-inventory-screens-to-the-22-november-redesign.md).
 */
function RowState({ row, kits, item }: { row: DemandRow; kits: readonly KitShort[]; item: Sku }) {
  const words = stockViews.demand;
  const short = kits.filter((kit) => kit.consumable_code === row.consumable_code && kit.city === row.city);
  const inSkus = (amount: number) => skusOf(skusFor(amount, item), item);
  const cityShort = row.held < row.expected;
  if (short.length === 0 && !cityShort) return <Badge tone="done">{words.enough}</Badge>;
  return (
    <span className={styles.sends}>
      {short.map((kit) => (
        <Badge key={kit.technician_id} tone="warning">
          {words.send(inSkus(kit.expected - kit.held), firstName(kit.technician))}
        </Badge>
      ))}
      {cityShort && <Badge tone="warning">{words.short(inSkus(row.expected - row.held))}</Badge>}
    </span>
  );
}

/** What the next four weeks will use beside what each city holds, each column sorting, narrowed by city. */
function DemandTable(props: {
  stock: Stock;
  rows: readonly DemandRow[];
  kits: readonly KitShort[];
  named: (code: string | null) => string;
}) {
  const { stock, named } = props;
  const words = stockViews.demand;
  const unit = (code: string) => skuOf(stock, code).unit;
  const [item, city, expected, held, status] = words.columns;
  const view = useTableView(props.rows, [
    { label: item, sort: (row: DemandRow) => named(row.consumable_code) },
    {
      label: city,
      sort: (row: DemandRow) => row.city ?? "",
      choice: (row: DemandRow) => row.city ?? words.noCity,
      width: "short",
    },
    { label: expected, sort: (row: DemandRow) => row.expected, figure: true, width: "count" },
    { label: held, sort: (row: DemandRow) => row.held, figure: true, width: "count" },
    { label: status, sort: (row: DemandRow) => row.held - row.expected, width: "state" },
  ]);
  return (
    <>
      <Narrowing view={view} label={words.find} />
      <TableScroll labelledBy="stock-demand">
        <Table>
          <thead>
            <tr>
              <SortHeads view={view} />
            </tr>
          </thead>
          <tbody>
            {view.shown.map((row) => (
              <tr key={`${row.consumable_code}/${row.city ?? ""}`}>
                <RowHead>{keptWhole(named(row.consumable_code))}</RowHead>
                <td>{row.city ?? words.noCity}</td>
                <td className={FIGURE}>{amountOf(row.expected, unit(row.consumable_code))}</td>
                <td className={FIGURE}>{amountOf(row.held, unit(row.consumable_code))}</td>
                <td>
                  <RowState row={row} kits={props.kits} item={skuOf(stock, row.consumable_code)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
    </>
  );
}

/** The weeks ahead Settings looks at, from the read the page makes for its figures too. */
export function Demand({ stock, loaded, retry }: { stock: Stock; loaded: Loaded<StockDemand>; retry: () => void }) {
  const words = stockViews.demand;
  const named = (code: string | null) =>
    code === null ? words.noProfile : (stock.consumables.find((each) => each.code === code)?.name ?? code);
  return (
    <Panel titleId="stock-demand" title={words.title(loaded.state === "loaded" ? loaded.value.days : null)}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && (
        <>
          {loaded.value.demand.length === 0 ? (
            <EmptyState look="panel" line={words.none(words.title(loaded.value.days))} />
          ) : (
            <DemandTable stock={stock} rows={loaded.value.demand} kits={loaded.value.kits_short} named={named} />
          )}
          {loaded.value.at_risk.length > 0 && (
            <>
              <h3 className={typeLook("card", form.ruleTitle)}>{words.atRisk}</h3>
              <ul className={styles.atRisk}>
                {loaded.value.at_risk.map((fit) => (
                  <li key={fit.appointment_id}>
                    {words.fit(
                      shortDate(indiaDate(fit.window_start)),
                      fit.city ?? words.noCity,
                      named(fit.consumable_code),
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
