// Stock (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md), a view at a time: what each
// place holds of each item and which is low, what expires, the latest movements, the labels and, for national managers,
// the places. A place holds the sum of its movements; a job's use comes out of its technician's kit. Low raises one
// alert (src/domain/inventory/stock.ts), so Tasks has no group for it.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { classes } from "@maneman/ui/classes";
import { Panel } from "@maneman/ui/Panel";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FIGURE, Table, TableScroll } from "@maneman/ui/Table";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { Suspense, useState } from "react";
import { go } from "@maneman/ui/router";
import { type Stock } from "../api.ts";
import { stockPath, type StockView } from "../route.ts";
import { stock as copy } from "../content/stock.ts";
import { useAccess } from "../lib/access.ts";
import { recordedBy } from "../lib/who.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView, type Column } from "@maneman/ui/useTableView";
import { skuOf, withoutTools } from "./holdings.ts";
import { placeName } from "./StockForm.tsx";
import { RecordMovement } from "./RecordMovement.tsx";
import { UploadMovements } from "./UploadMovements.tsx";
import type { LabelsFor } from "./Labels.tsx";
import { firstShowing, Grouping, NarrowChips, OnHand, type Narrowed, type Showing } from "./OnHand.tsx";
import { StockFigures } from "./StockFigures.tsx";
import { useLoad } from "@maneman/ui/useLoad";
import { stockApi } from "./stock-api.ts";
import { SearchInput } from "@maneman/ui/SearchInput";
import { Toolbar } from "@maneman/ui/Toolbar";
import styles from "./stock.module.css";
import { useStock } from "./useStock.ts";
import { mayOpenView } from "./views.ts";
import { PageActions } from "../frame/PageHead.tsx";

/** The places, read only by national managers, so the panel loads only for them. */
const PlacesPanel = lazyScreen(() => import("./PlacesPanel.tsx").then((module) => module.PlacesPanel));

/** The totals by zone or city, and the lots that expire soon, each loaded when shown. */
const Totals = lazyScreen(() => import("./Totals.tsx").then((module) => module.Totals));
const Expiring = lazyScreen(() => import("./Expiring.tsx").then((module) => module.Expiring));
const Demand = lazyScreen(() => import("./Demand.tsx").then((module) => module.Demand));

/** The labels of pieces and lots, loaded for those who may print them. */
const Labels = lazyScreen(() => import("./Labels.tsx").then((module) => module.Labels));

/** What is on its way, which loads only while something is. */
const InTransit = lazyScreen(() => import("./InTransit.tsx").then((module) => module.InTransit));

type Movement = Stock["movements"][number];

/** The latest movements, sorted and narrowed on the page: what moved, where, why and by whom. */
function Movements({ stock }: { stock: Stock }) {
  const words = copy.movements;
  const consumable = (row: Movement) =>
    stock.consumables.find((each) => each.code === row.consumable_code)?.name ?? row.consumable_code;
  const place = (row: Movement) => placeName(stock, row.place_id);
  const why = (row: Movement) => words.reasons[row.reason];
  const who = (row: Movement) => (row.reason === "used" ? placeName(stock, row.by) : recordedBy(row.by));
  const [when, what, where, change, reason, by] = words.columns;
  const columns: readonly Column<Movement>[] = [
    { label: when, sort: (row) => row.at, width: "amount" },
    { label: what, sort: consumable, choice: consumable },
    { label: where, sort: place, choice: place, width: "amount" },
    { label: change, sort: (row) => row.quantity, width: "count" },
    { label: reason, sort: why, choice: why, width: "state" },
    { label: by, sort: who },
  ];
  const view = useTableView(stock.movements, columns, {
    search: (row) => [consumable(row), place(row), why(row), who(row)].join(" "),
    sorted: { column: 0, direction: "descending" },
  });
  return (
    <Panel titleId="stock-movements" title={words.title}>
      {stock.movements.length === 0 ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <>
          <Narrowing view={view} label={words.narrow} />
          <TableScroll labelledBy="stock-movements">
            <Table controls>
              <thead>
                <tr>
                  <SortHeads view={view} />
                </tr>
              </thead>
              <tbody>
                {view.shown.map((movement, index) => (
                  <tr key={`${movement.at}-${String(index)}`}>
                    <td>
                      {shortDate(indiaDate(movement.at))}, {indiaClock(movement.at)}
                    </td>
                    <td>{keptWhole(consumable(movement))}</td>
                    <td>{place(movement)}</td>
                    {/* What left a place in the error's red, as the redesign draws it. */}
                    <td className={classes(FIGURE, movement.quantity < 0 && styles.taken)}>
                      {words.change(movement.quantity, skuOf(stock, movement.consumable_code))}
                    </td>
                    <td>{why(movement)}</td>
                    <td>{who(movement)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
          <TableEnd view={view} />
        </>
      )}
    </Panel>
  );
}

/**
 * Whose stock the table shows, and, for one place, the chips that narrow its items and the box that finds one, on one
 * line above it as the redesign draws them.
 */
function OnHandTools(props: {
  stock: Stock;
  showing: Showing;
  onShow: (showing: Showing) => void;
  narrowed: Narrowed;
  onNarrow: (narrowed: Narrowed) => void;
}) {
  const { stock, showing, narrowed } = props;
  const place = showing.by === "place" ? showing.place : null;
  return (
    <Toolbar label={copy.narrow.label} className={styles.onHandTools}>
      <Grouping stock={stock} showing={showing} onShow={props.onShow} />
      {place !== null && (
        <>
          <NarrowChips
            stock={stock}
            place={place}
            narrowing={narrowed.narrowing}
            onNarrow={(narrowing) => {
              props.onNarrow({ ...narrowed, narrowing });
            }}
          />
          <SearchInput
            label={copy.narrow.find}
            value={narrowed.found}
            maxLength={60}
            className={styles.find}
            onChange={(found) => {
              props.onNarrow({ ...narrowed, found });
            }}
          />
        </>
      )}
    </Toolbar>
  );
}

/** What each place holds, by place or in totals, and what is wanted and on its way. */
function OnHandView(props: { stock: Stock; onChanged: (next: Stock) => void }) {
  const stock = withoutTools(props.stock);
  const [showing, setShowing] = useState<Showing>(() => firstShowing(stock));
  const [narrowed, setNarrowed] = useState<Narrowed>({ narrowing: "all", found: "" });
  // One read of the weeks ahead, for the figures and the table both.
  const [demand, retryDemand] = useLoad(stockApi.demand);
  return (
    <>
      <StockFigures stock={stock} showing={showing} demand={demand} />
      <OnHandTools stock={stock} showing={showing} onShow={setShowing} narrowed={narrowed} onNarrow={setNarrowed} />
      <Panel titleId="stock-on-hand" title={copy.onHand}>
        {showing.by === "place" ? (
          <OnHand stock={stock} place={showing.place} narrowed={narrowed} />
        ) : (
          <Suspense fallback={<PanelLoading />}>
            <Totals stock={stock} by={showing.by} />
          </Suspense>
        )}
      </Panel>
      <Suspense fallback={<PanelLoading />}>
        <Demand stock={stock} loaded={demand} retry={retryDemand} />
      </Suspense>
      {stock.in_transit.length > 0 && (
        <Suspense fallback={<PanelLoading />}>
          <InTransit stock={props.stock} onChanged={props.onChanged} />
        </Suspense>
      )}
    </>
  );
}

/**
 * Recording a movement, or a file of them, from the page's head: a hair system's delivery answers where its labels
 * are; a file holds no hair system. Neither takes a tool, which is sent and moved from Tools.
 */
function RecordFromHead(props: { stock: Stock; onRecorded: (after: Stock, labels: LabelsFor | null) => void }) {
  const stock = withoutTools(props.stock);
  return (
    <PageActions>
      <UploadMovements
        stock={stock}
        onRecorded={(after) => {
          props.onRecorded(after, null);
        }}
      />
      <RecordMovement
        stock={stock}
        onRecorded={(after, recorded, close) => {
          const hairSystem = after.consumables.some((each) => each.code === recorded.code && each.hair_system);
          const labels = recorded.kind === "delivery" && hairSystem ? { code: recorded.code, place: "central" } : null;
          props.onRecorded(after, labels);
          if (labels !== null) close();
        }}
      />
    </PageActions>
  );
}

/**
 * Stock, at the view its address names (a tab of Inventory's own, ../frame/SectionGroups.tsx); On hand for one the
 * person may not open.
 */
export function StockScreen({ view }: { view: StockView }) {
  const { loaded, retry, current, setStock } = useStock();
  /** A hair system's delivery opens its labels at the warehouse, afresh each time. */
  const [labelsFor, setLabelsFor] = useState<{ readonly at: LabelsFor; readonly time: number } | null>(null);
  const access = useAccess();
  if (current === null) {
    return loaded.state === "failed" ? <PanelFailed onRetry={retry} requestId={loaded.requestId} /> : <PanelLoading />;
  }
  const shown = mayOpenView(view, access.mayCall) ? view : "on-hand";
  return (
    <>
      <RecordFromHead
        stock={current}
        onRecorded={(after, labels) => {
          setStock(after);
          if (labels === null) return;
          setLabelsFor({ at: labels, time: (labelsFor?.time ?? 0) + 1 });
          go(stockPath("labels"));
        }}
      />
      <div className={styles.screen}>
        {shown === "on-hand" && <OnHandView stock={current} onChanged={setStock} />}
        {shown === "movements" && <Movements stock={current} />}
        <Suspense fallback={<PanelLoading />}>
          {shown === "expiring" && <Expiring stock={current} />}
          {shown === "labels" && (
            <Labels key={String(labelsFor?.time ?? 0)} stock={current} focus={labelsFor?.at ?? null} />
          )}
          {shown === "places" && <PlacesPanel stock={withoutTools(current)} onChanged={setStock} />}
        </Suspense>
      </div>
    </>
  );
}
