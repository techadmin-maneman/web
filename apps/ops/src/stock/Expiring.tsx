// Stock · Expiring (docs/decisions/0159-stock-views-and-expiry.md): every lot within reach that expires within ops'
// warning days (`stock_watch`), or has, soonest first, with where it is, how much is there and what that is worth. The
// morning alert says the same in the chat; here ops act on it, moving the stock or writing it off from its row.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { ListTotal, Narrowing, SortHeads, TableEnd, TableTotal } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { addDays, listDate } from "@maneman/web-kit/dates";
import { sumOf } from "@maneman/web-kit/figures";
import { amountsWhole, dotsKept, dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { roundRupees } from "@maneman/web-kit/money";
import { useRef, useState } from "react";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import { stockViews } from "../content/stock-views.ts";
import { useAccess } from "../lib/access.ts";
import { useHeadingAfter } from "../lib/heading-after.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { skuOf } from "./holdings.ts";
import { RECORDING } from "./RecordMovement.tsx";
import { mayRecordAt, mayTransfer, placeName, StockForm } from "./StockForm.tsx";
import { useCosts, type Costs } from "./useCosts.ts";

const words = stockViews.expiring;

/** The lots that expire by the warning's end, soonest first, each where it is held. */
function expiringLots(stock: Stock) {
  const until = addDays(stock.today, stock.expiry_warning_days);
  return stock.holdings
    .flatMap((holding) =>
      holding.lots.map((lot) => ({ ...lot, code: holding.consumable_code, place: holding.place_id })),
    )
    .flatMap(({ expires_on: on, ...lot }) => (on !== null && on <= until ? [{ ...lot, on }] : []))
    .sort((a, b) => a.on.localeCompare(b.on));
}

type ExpiringLot = ReturnType<typeof expiringLots>[number];
type Act = "transfer" | "write_off";

/** Its row: a lot is listed once at each place that holds it. */
const rowOf = (lot: ExpiringLot): string => `${lot.id}/${lot.place}`;

/** What the person may do about a lot where it is. */
function useActs(stock: Stock): (lot: ExpiringLot) => readonly Act[] {
  const { mayCall } = useAccess();
  const acts = (["transfer", "write_off"] as const).filter(
    (act) => mayCall(RECORDING[act]) && (act === "write_off" || mayTransfer(stock)),
  );
  return (lot) => (mayRecordAt(stock, lot.place) ? acts : []);
}

/** What the table and the phone's list say of a lot. */
const saying = (stock: Stock, costs: Costs) => ({
  item: (lot: ExpiringLot) => stock.consumables.find((each) => each.code === lot.code)?.name ?? lot.code,
  place: (lot: ExpiringLot) => placeName(stock, lot.place),
  left: (lot: ExpiringLot) => copy.held(lot.quantity, skuOf(stock, lot.code)),
  day: (lot: ExpiringLot) => listDate(lot.on, Number(stock.today.slice(0, 4))),
  expired: (lot: ExpiringLot) => lot.on < stock.today,
  /** At cost, in paise; null while the costs are not to hand. */
  value: (lot: ExpiringLot) =>
    costs !== null && typeof costs === "object" ? lot.quantity * (costs.at.get(lot.code) ?? 0) : null,
});

/** As the table narrows, a lot's code stands beneath its item. */
const LOT = "first";

function columnsFor(said: ReturnType<typeof saying>, costs: Costs): readonly Column<ExpiringLot>[] {
  const [item, lotHead, where, left, expires] = words.columns;
  const known = costs !== null && typeof costs === "object";
  const columns: Column<ExpiringLot>[] = [
    { label: item, sort: said.item, choice: said.item },
    { label: lotHead, sort: (lot) => lot.lot_code, width: "short", givesWay: LOT },
    { label: where, sort: said.place, choice: said.place },
    { label: left, sort: (lot) => lot.quantity, figure: true, width: "count" },
    { label: expires, sort: (lot) => lot.on, width: "short" },
  ];
  if (costs === null) return columns;
  const total = (lots: readonly ExpiringLot[]) =>
    known ? roundRupees(sumOf(lots, (lot) => said.value(lot) ?? 0)) : "";
  return [
    ...columns,
    {
      label: words.value,
      ...(known ? { sort: (lot: ExpiringLot) => said.value(lot) ?? 0 } : {}),
      ...(costs === "failed" ? {} : { total }),
      figure: true,
    },
  ];
}

interface Drawn {
  readonly said: ReturnType<typeof saying>;
  readonly costs: Costs;
  readonly view: TableView<ExpiringLot>;
  readonly actsOn: (lot: ExpiringLot) => readonly Act[];
  readonly onAct: (lot: ExpiringLot, act: Act) => void;
}

function LotRow({ said, costs, actsOn, onAct, lot }: Omit<Drawn, "view"> & { readonly lot: ExpiringLot }) {
  const expired = said.expired(lot);
  const value = said.value(lot);
  const acts = actsOn(lot);
  return (
    <tr>
      <RowHead>
        {keptWhole(dotsKept(said.item(lot)))}
        <CellDetail once={LOT}>{lot.lot_code}</CellDetail>
      </RowHead>
      <td className={givesWay(LOT)}>{lot.lot_code}</td>
      <td>{said.place(lot)}</td>
      <td className={FIGURE}>{said.left(lot)}</td>
      <td>
        <Badge tone={expired ? "error" : "attention"}>{said.day(lot)}</Badge>
        {expired && (
          <>
            {" "}
            <Badge tone="error">{words.expired}</Badge>
          </>
        )}
      </td>
      {costs !== null && (
        <td className={FIGURE}>
          {costs === "failed" && <NoValue />}
          {value !== null && roundRupees(value)}
        </td>
      )}
      <td className={ACTIONS}>
        <RowActions>
          {acts.includes("transfer") && (
            <RowButton
              icon={ACTION_ICONS.arrowRightLeft}
              aria-label={words.transfer(lot.lot_code, said.place(lot))}
              onClick={() => {
                onAct(lot, "transfer");
              }}
            >
              {copy.record.kinds.transfer}
            </RowButton>
          )}
          {acts.includes("write_off") && (
            <RowButton
              icon={ACTION_ICONS.packageX}
              aria-label={words.writeOff(lot.lot_code, said.place(lot))}
              onClick={() => {
                onAct(lot, "write_off");
              }}
            >
              {copy.record.kinds.write_off}
            </RowButton>
          )}
        </RowActions>
      </td>
    </tr>
  );
}

function DeskTable(drawn: Drawn) {
  const { view } = drawn;
  return (
    <TableScroll labelledBy="stock-expiring">
      <Table controls>
        <thead>
          <tr>
            <SortHeads view={view} />
            <th scope="col" className={columnWidth("fit")}>
              <VisuallyHidden>{words.actions}</VisuallyHidden>
            </th>
          </tr>
        </thead>
        <tbody>
          {view.shown.map((lot) => (
            <LotRow key={rowOf(lot)} {...drawn} lot={lot} />
          ))}
        </tbody>
        <TableTotal view={view} after={1} />
      </Table>
    </TableScroll>
  );
}

/** A lot's row opens what is likeliest done about it: an expired one is written off, one still good moved. */
function PhoneList({ said, view, actsOn, onAct }: Drawn) {
  return (
    <>
      <ListRows label={words.title} inPanel>
        {view.shown.map((lot) => {
          const expired = said.expired(lot);
          const value = said.value(lot);
          const acts = actsOn(lot);
          const [act] = expired ? acts.toReversed() : acts;
          return (
            <ListRow
              key={rowOf(lot)}
              title={keptWhole(dotsKept(said.item(lot)))}
              meta={amountsWhole(
                dotted(lot.lot_code, said.place(lot), said.left(lot), value === null ? null : roundRupees(value)),
              )}
              end={expired ? words.expired : said.day(lot)}
              endTone={expired ? "error" : "attention"}
              rule={expired ? "warning" : undefined}
              chevron={act !== undefined}
              onClick={
                act === undefined
                  ? undefined
                  : () => {
                      onAct(lot, act);
                    }
              }
            />
          );
        })}
      </ListRows>
      <ListTotal view={view} />
    </>
  );
}

function Lots({ stock, onAct }: { readonly stock: Stock; readonly onAct: Drawn["onAct"] }) {
  const costs = useCosts();
  const said = saying(stock, costs);
  const view = useTableView(expiringLots(stock), columnsFor(said, costs), {
    search: (lot) => `${said.item(lot)} ${lot.lot_code} ${said.place(lot)}`,
  });
  const drawn = { said, costs, view, actsOn: useActs(stock), onAct };
  const phone = useIsPhone();
  return (
    <>
      <Narrowing view={view} label={words.find} />
      {phone ? <PhoneList {...drawn} /> : <DeskTable {...drawn} />}
      <TableEnd view={view} />
    </>
  );
}

export function Expiring({ stock, onChanged }: { stock: Stock; onChanged: (next: Stock) => void }) {
  const [acting, setActing] = useState<{ readonly lot: ExpiringLot; readonly act: Act } | null>(null);
  const actsOn = useActs(stock);
  const [said, say] = useSaid();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const close = () => {
    setActing(null);
  };
  const others = acting === null ? [] : actsOn(acting.lot).filter((act) => act !== acting.act);
  return (
    <Panel titleId="stock-expiring" title={words.title} headingRef={heading}>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {expiringLots(stock).length === 0 ? (
        <EmptyState look="panel" line={words.none(stock.expiry_warning_days)} />
      ) : (
        <>
          <Note>{words.within(stock.expiry_warning_days)}</Note>
          <Lots
            stock={stock}
            onAct={(lot, act) => {
              setActing({ lot, act });
            }}
          />
        </>
      )}
      {acting !== null && (
        <FormDrawer title={copy.record.title} onClose={close}>
          <StockForm
            stock={stock}
            lot={acting.lot}
            kinds={[acting.act, ...others]}
            onRecorded={(after) => {
              close();
              onChanged(after);
              if (!expiringLots(after).some((lot) => rowOf(lot) === rowOf(acting.lot))) focusHeading(rowOf(acting.lot));
              say(copy.recorded);
            }}
          />
        </FormDrawer>
      )}
    </Panel>
  );
}
