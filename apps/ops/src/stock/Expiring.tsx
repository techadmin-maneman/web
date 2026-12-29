// Stock · Expiring (docs/decisions/0159-stock-views-and-expiry.md): every lot within reach that expires within ops'
// warning days (`stock_watch`), or has, soonest first, with where it is, how much is there and what that is worth. The
// morning alert says the same in the chat; here ops act on it, moving the stock or writing it off from its row.

import { Badge } from "@maneman/ui/Badge";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Drawer } from "@maneman/ui/Drawer";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, RowHead, Table, TableScroll } from "@maneman/ui/Table";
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
import { useHeadingAfter } from "../lib/heading-after.ts";
import { useIsPhone } from "../lib/media.ts";
import { useSaid } from "../lib/said.ts";
import { skuOf } from "./holdings.ts";
import { LotActButtons, useLotActs, type LotAct } from "./LotActs.tsx";
import { placeName, StockForm } from "./StockForm.tsx";
import { useCosts, type Costs } from "./useCosts.ts";
import { STATE_TONES } from "../lib/state-tones.ts";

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

/** Its row: a lot is listed once at each place that holds it. */
const rowOf = (lot: ExpiringLot): string => `${lot.id}/${lot.place}`;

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
  readonly actsAt: (place: string) => readonly LotAct[];
  readonly onAct: (lot: ExpiringLot, act: LotAct) => void;
}

function LotRow({ said, costs, actsAt, onAct, lot }: Omit<Drawn, "view"> & { readonly lot: ExpiringLot }) {
  const expired = said.expired(lot);
  const value = said.value(lot);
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
        <Badge tone={expired ? STATE_TONES.lot.expired : STATE_TONES.lot.soon}>{said.day(lot)}</Badge>
        {expired && (
          <>
            {" "}
            <Badge tone={STATE_TONES.lot.expired}>{words.expired}</Badge>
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
        <LotActButtons
          acts={actsAt(lot.place)}
          lotCode={lot.lot_code}
          place={said.place(lot)}
          onAct={(act) => {
            onAct(lot, act);
          }}
        />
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
function PhoneList({ said, view, actsAt, onAct }: Drawn) {
  return (
    <>
      <ListRows label={words.title} inPanel>
        {view.shown.map((lot) => {
          const expired = said.expired(lot);
          const value = said.value(lot);
          const acts = actsAt(lot.place);
          const [act] = expired ? acts.toReversed() : acts;
          return (
            <ListRow
              key={rowOf(lot)}
              title={keptWhole(dotsKept(said.item(lot)))}
              meta={amountsWhole(
                dotted(lot.lot_code, said.place(lot), said.left(lot), value === null ? null : roundRupees(value)),
              )}
              end={expired ? words.expired : said.day(lot)}
              endTone={expired ? STATE_TONES.lot.expired : STATE_TONES.lot.soon}
              rule={expired ? "error" : undefined}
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
  const drawn = { said, costs, view, actsAt: useLotActs(stock), onAct };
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
  const [acting, setActing] = useState<{ readonly lot: ExpiringLot; readonly act: LotAct } | null>(null);
  const actsAt = useLotActs(stock);
  const [said, say] = useSaid();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useHeadingAfter(heading);
  const close = () => {
    setActing(null);
  };
  const others = acting === null ? [] : actsAt(acting.lot.place).filter((act) => act !== acting.act);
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
        <Drawer title={copy.record.title} onClose={close}>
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
        </Drawer>
      )}
    </Panel>
  );
}
