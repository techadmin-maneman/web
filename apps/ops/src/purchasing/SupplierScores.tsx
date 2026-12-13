// Operations · Purchasing, the supplier scorecard (docs/decisions/0172-supplier-scorecard.md): each supplier's last
// twelve months, on time in full, lead time against promised, what arrived damaged or failed its check, and claims.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { NoValue } from "@maneman/ui/NoValue";
import { Panel } from "@maneman/ui/Panel";
import { classes } from "@maneman/ui/classes";
import { CellDetail, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { SortHeads, SortOnce } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import { useLoad } from "@maneman/ui/useLoad";
import { inCurrency } from "@maneman/web-kit/money";
import { purchasing as copy } from "../content/purchasing.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { RowHead } from "@maneman/ui/RowHead";
import { purchasingApi } from "./purchasing-api.ts";

const loadScores = () => purchasingApi.scorecard();

/** A score with nothing to measure yet, as the console writes an empty value. */
const orNone = (line: string) => (line === "" ? <NoValue /> : line);

type Score = Success<paths["/api/supplier-scorecard"]["get"]>["suppliers"][number];

const [supplier, orders, onTime, lead, failed, damaged, claims, credited] = copy.scorecard.columns;

/** As the table narrows, how many orders there were stands beneath the supplier, what arrived damaged beneath what failed
 * its check, and what was credited beneath the claims won. */
const LESS_READ = "first";

const creditedOf = (score: Score) => (score.credited > 0 ? inCurrency(score.credited, score.currency) : <NoValue />);

/** Every column sorts, a figure each but the supplier's name. */
const COLUMNS: readonly Column<Score>[] = [
  { label: supplier, sort: (score) => score.name },
  { label: orders, sort: (score) => score.orders, figure: true, width: "count", givesWay: LESS_READ },
  { label: onTime, sort: (score) => score.on_time_in_full_percent ?? -1, figure: true, width: "count" },
  { label: lead, sort: (score) => score.lead_days ?? -1, figure: true, width: "count" },
  { label: failed, sort: (score) => score.failed_check_percent ?? -1, figure: true, width: "count" },
  {
    label: damaged,
    sort: (score) => score.damaged_percent ?? -1,
    figure: true,
    width: "count",
    givesWay: LESS_READ,
  },
  { label: claims, sort: (score) => score.claims_accepted, figure: true, width: "count" },
  {
    label: credited,
    sort: (score) => score.credited,
    figure: true,
    width: "amount",
    givesWay: LESS_READ,
  },
];

function ScoreTable({ scores }: { scores: readonly Score[] }) {
  const view = useTableView(scores, COLUMNS);
  return (
    <TableScroll labelledBy="supplier-scores">
      <SortOnce view={view} />
      <Table>
        <thead>
          <tr>
            <SortHeads view={view} />
          </tr>
        </thead>
        <tbody>
          {view.shown.map((score) => (
            <tr key={score.supplier_id}>
              <RowHead>
                {score.name}
                <CellDetail once={LESS_READ} name={orders}>
                  {score.orders}
                </CellDetail>
              </RowHead>
              <td className={classes(FIGURE, givesWay(LESS_READ))}>{score.orders}</td>
              <td className={FIGURE}>{orNone(copy.scorecard.percent(score.on_time_in_full_percent))}</td>
              <td className={FIGURE}>{orNone(copy.scorecard.days(score.lead_days, score.promised_days))}</td>
              <td className={FIGURE}>
                {orNone(copy.scorecard.percent(score.failed_check_percent))}
                <CellDetail once={LESS_READ} name={damaged}>
                  {orNone(copy.scorecard.percent(score.damaged_percent))}
                </CellDetail>
              </td>
              <td className={classes(FIGURE, givesWay(LESS_READ))}>
                {orNone(copy.scorecard.percent(score.damaged_percent))}
              </td>
              <td className={FIGURE}>
                {orNone(copy.scorecard.claims(score.claims_accepted, score.claims_settled))}
                <CellDetail once={LESS_READ} name={credited}>
                  {creditedOf(score)}
                </CellDetail>
              </td>
              <td className={classes(FIGURE, givesWay(LESS_READ))}>{creditedOf(score)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

export function SupplierScores() {
  const [loaded, retry] = useLoad(loadScores);
  return (
    <Panel titleId="supplier-scores" title={copy.scorecard.title}>
      <Note>{copy.scorecard.note}</Note>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && loaded.value.suppliers.length === 0 && (
        <EmptyState look="panel" line={copy.scorecard.none} />
      )}
      {loaded.state === "loaded" && loaded.value.suppliers.length > 0 && <ScoreTable scores={loaded.value.suppliers} />}
    </Panel>
  );
}
