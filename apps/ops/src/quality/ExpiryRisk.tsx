// Value at risk on the Quality page (docs/decisions/0188-failure-rates-and-value-at-risk.md): each lot that will not
// all be used before it expires at its place's pace, valued at its landed cost, with what to do about it, and done
// from its row: moved or written off in Stock's own drawer.

import { isFocusFree } from "@maneman/ui/arrival";
import { codeWhole, dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import type { Success } from "@maneman/web-kit/api";
import { plainDate } from "@maneman/web-kit/plain-date";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, Table, TableScroll } from "@maneman/ui/Table";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useLoad, valueOfLoad, type Loaded } from "@maneman/ui/useLoad";
import { roundRupees } from "@maneman/web-kit/money";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Stock } from "../api.ts";
import type { paths } from "../api-schema.ts";
import { quality as copy } from "../content/quality.ts";
import { stock as stockCopy } from "../content/stock.ts";
import { stockViews } from "../content/stock-views.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { LotActButtons, StockForm, useLotActs, type LotAct } from "../stock/index.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { amountOf, sumOf } from "@maneman/web-kit/figures";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { RowHead } from "@maneman/ui/RowHead";

export type Risk = Success<paths["/api/stock/expiry-risk"]["get"]>;
type Lot = Risk["lots"][number];

/** Its row: a lot is listed once at each place that holds it. */
const rowOf = (lot: Lot): string => `${lot.lot_id}/${lot.place_id}`;

const todo = (lot: Lot) =>
  lot.suggestion === "move" && lot.move_to !== null ? copy.moveTo(lot.move_to) : copy.suggestions[lot.suggestion];

const [placeHead, itemHead, lotHead, expiresHead, leftHead, valueHead, todoHead] = copy.riskColumns;

/** As the table narrows, the lot stands beneath its item. */
const LOT = "first";

/** What is left is in each item's own unit, so only its value adds up. */
const COLUMNS: readonly Column<Lot>[] = [
  { label: placeHead, sort: (lot) => lot.place, choice: (lot) => lot.place, width: "amount" },
  { label: itemHead, sort: (lot) => lot.name, choice: (lot) => lot.name },
  { label: lotHead, sort: (lot) => lot.lot_code, width: "short", givesWay: LOT },
  { label: expiresHead, sort: (lot) => lot.expires_on, width: "short" },
  { label: leftHead, sort: (lot) => lot.quantity, figure: true, width: "count" },
  {
    label: valueHead,
    sort: (lot) => lot.value,
    total: (lots) => roundRupees(sumOf(lots, (lot) => lot.value)),
    figure: true,
    width: "amount",
  },
  { label: todoHead, sort: todo, choice: todo, width: "state" },
];

interface Drawn {
  readonly view: TableView<Lot>;
  readonly actsAt: (place: string) => readonly LotAct[];
  readonly onAct: (lot: Lot, act: LotAct) => void;
}

function DeskTable({ view, actsAt, onAct }: Drawn) {
  return (
    <TableScroll labelledBy="quality-risk">
      <Table controls>
        <thead>
          <tr>
            <SortHeads view={view} />
            <th scope="col" className={columnWidth("fit")}>
              <VisuallyHidden>{stockViews.expiring.actions}</VisuallyHidden>
            </th>
          </tr>
        </thead>
        <tbody>
          {view.shown.map((lot) => (
            <tr key={rowOf(lot)}>
              <RowHead>{lot.place}</RowHead>
              <td>
                {keptWhole(lot.name)}
                <CellDetail once={LOT} name={lotHead}>
                  {lot.lot_code}
                </CellDetail>
              </td>
              <td className={givesWay(LOT)}>{lot.lot_code}</td>
              <td>{plainDate(lot.expires_on)}</td>
              <td className={FIGURE}>{keptWhole(amountOf(lot.quantity, lot.unit))}</td>
              <td className={FIGURE}>{roundRupees(lot.value)}</td>
              <td>{todo(lot)}</td>
              <td className={ACTIONS}>
                <LotActButtons
                  acts={actsAt(lot.place_id)}
                  lotCode={lot.lot_code}
                  place={lot.place}
                  onAct={(act) => {
                    onAct(lot, act);
                  }}
                />
              </td>
            </tr>
          ))}
        </tbody>
        <TableTotal view={view} after={1} />
      </Table>
    </TableScroll>
  );
}

/** A lot's row opens what is likeliest done about it: one to write off is written off, one still good moved. */
function PhoneList({ view, actsAt, onAct }: Drawn) {
  return (
    <>
      <ViewRows
        rows={view.shown}
        label={copy.risk}
        row={(lot) => {
          const acts = actsAt(lot.place_id);
          const [act] = lot.suggestion === "write_off" ? acts.toReversed() : acts;
          return {
            key: rowOf(lot),
            title: dotted(keptWhole(dotsKept(lot.name)), codeWhole(lot.lot_code)),
            meta: dotted(lot.place, plainDate(lot.expires_on), todo(lot)),
            end: roundRupees(lot.value),
            chevron: act !== undefined,
            ...(act === undefined
              ? {}
              : {
                  onClick: () => {
                    onAct(lot, act);
                  },
                }),
          };
        }}
      />
      <ListTotal view={view} />
    </>
  );
}

function Lots({ lots, actsAt, onAct }: Omit<Drawn, "view"> & { readonly lots: readonly Lot[] }) {
  const view = useTableView(lots, COLUMNS, { search: (lot) => `${lot.place} ${lot.name} ${lot.lot_code}` });
  const phone = useIsPhone();
  const drawn = { view, actsAt, onAct };
  return (
    <>
      <Narrowing view={view} label={copy.findLot} />
      {phone ? <PhoneList {...drawn} /> : <DeskTable {...drawn} />}
      <TableEnd view={view} />
    </>
  );
}

/** Stock's own drawer on the lot, what is left over of it filled in; opened at once, the stock read inside it. */
function ActDrawer(props: {
  readonly lot: Lot;
  readonly act: LotAct;
  readonly acts: readonly LotAct[];
  readonly stock: Loaded<Stock>;
  readonly onRetry: () => void;
  readonly onRecorded: (after: Stock) => void;
  readonly onClose: () => void;
}) {
  const { lot, act, stock } = props;
  return (
    <FormDrawer title={stockCopy.record.title} onClose={props.onClose}>
      {stock.state === "loading" && <PanelLoading />}
      {stock.state === "failed" && <PanelFailed onRetry={props.onRetry} requestId={stock.requestId} />}
      {stock.state === "loaded" && (
        <StockForm
          stock={stock.value}
          lot={{ id: lot.lot_id, code: lot.consumable_code, place: lot.place_id, quantity: lot.quantity }}
          kinds={[act, ...props.acts.filter((each) => each !== act)]}
          onRecorded={props.onRecorded}
        />
      )}
    </FormDrawer>
  );
}

function LoadedRisk({ risk, onGone }: { risk: Risk; onGone: () => void }) {
  const [stock, retryStock, setStock] = useLoad(api.stock);
  const actsAt = useLotActs(valueOfLoad(stock));
  const [acting, setActing] = useState<{ readonly lot: Lot; readonly act: LotAct } | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);
  const [said, say] = useSaid();
  // The risk is read again once the drawer has closed: the lot dealt with leaves the list only then.
  const gone = recorded !== null && !risk.lots.some((lot) => rowOf(lot) === recorded);
  useEffect(() => {
    if (gone && isFocusFree()) onGone();
  }, [gone, onGone]);
  const close = () => {
    setActing(null);
  };
  return (
    <>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {risk.lots.length === 0 ? (
        <EmptyState look="panel" line={copy.noRisk} />
      ) : (
        <Lots
          lots={risk.lots}
          actsAt={actsAt}
          onAct={(lot, act) => {
            setRecorded(null);
            setActing({ lot, act });
          }}
        />
      )}
      {acting !== null && (
        <ActDrawer
          {...acting}
          acts={actsAt(acting.lot.place_id)}
          stock={stock}
          onRetry={retryStock}
          onRecorded={(after) => {
            close();
            setStock(after);
            setRecorded(rowOf(acting.lot));
            say(stockCopy.recorded);
          }}
          onClose={close}
        />
      )}
    </>
  );
}

export function ExpiryRiskPanel({ loaded, onRetry }: { loaded: Loaded<Risk>; onRetry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useCallback(() => heading.current?.focus(), []);
  return (
    <Panel titleId="quality-risk" title={copy.risk} headingRef={heading}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={onRetry} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <LoadedRisk risk={loaded.value} onGone={focusHeading} />}
    </Panel>
  );
}
