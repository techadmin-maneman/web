// Stock · To send (docs/decisions/0451-what-to-send-or-order.md): what the visits booked need moved or ordered, an item
// at a time, the soonest needed first. An item with one transfer or order is a row; one with several opens to them. What
// is on its way stays until it arrives, to be received or sent back.

import { EmptyState } from "@maneman/ui/EmptyState";
import { ExpandedRow, ExpandRows, useOpened } from "@maneman/ui/ExpandRows";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Panel } from "@maneman/ui/Panel";
import { Refusal } from "@maneman/ui/Refusal";
import { RowButton } from "@maneman/ui/Button";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { ACTIONS, CellDetail, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate } from "@maneman/web-kit/dates";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Suspense, useRef, useState } from "react";
import type { Stock, StockToSend } from "../api.ts";
import { dispatch } from "../content/dispatch.ts";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { stockTransit } from "../content/stock-transit.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useIsBelowDesk } from "../lib/media.ts";
import { personPath } from "../route.ts";
import { stockApi } from "./stock-api.ts";
import { byItem, countsOf, openFirst, waits, type ItemMoves, type Move } from "./to-send.ts";
import {
  actsOf,
  amountIn,
  Day,
  From,
  isBehind,
  itemName,
  ItemName,
  leaves,
  mayAct,
  OnItsWay,
  reaches,
  To,
  type Listing,
} from "./to-send-parts.tsx";
import { ToSendCards } from "./ToSendCards.tsx";
import styles from "./to-send.module.css";

/** The drawer that counts a transfer in, which few visits to the page open. */
const ReceivingDrawer = lazyScreen(() => import("./InTransit.tsx").then((module) => module.ReceivingDrawer));

/** How it is on its way goes beneath the day it is needed as the table narrows. */
const WAY = "early";
/** An item's rows are open at first where one is needed within so many days: a card is taller than a row. */
const OPEN_WITHIN = { table: 7, cards: 1 };

function ActCell({ list, move }: { readonly list: Listing; readonly move: Move }) {
  if (!mayAct(list)) return null;
  return (
    <td className={ACTIONS}>
      <RowActions>
        {actsOf(list, move).map((act) =>
          "to" in act ? (
            <OpsLink key={act.words} to={act.to}>
              {act.words}
            </OpsLink>
          ) : (
            <RowButton key={act.words} icon={act.icon} aria-label={act.label} onClick={act.press}>
              {act.words}
            </RowButton>
          ),
        )}
      </RowActions>
    </td>
  );
}

/** A transfer's or an order's cells after the item's. */
function MoveCells({ list, move }: { readonly list: Listing; readonly move: Move }) {
  const { stock } = list;
  const way = <OnItsWay move={move} today={stock.today} />;
  return (
    <>
      <td>
        <From stock={stock} move={move} />
      </td>
      <td>
        <To stock={stock} move={move} />
      </td>
      <td className={FIGURE}>{amountIn(stock, [move])}</td>
      <td>
        <Day day={move.needed_on} today={stock.today} />
        {!waits(move) && <CellDetail once={WAY}>{way}</CellDetail>}
      </td>
      <td className={givesWay(WAY)}>{way}</td>
      <ActCell list={list} move={move} />
    </>
  );
}

/** Several places as how many they are; one by its name. */
function placesOf(names: readonly string[]): string {
  const each = new Set(names);
  return each.size === 1 ? (names[0] ?? "") : copy.places(each.size);
}

/** "1 of 2", in red where one of them is late; nothing where none is on its way. */
function WayOfSeveral({ moves, today }: { readonly moves: readonly Move[]; readonly today: string }) {
  const way = moves.filter((move) => !waits(move));
  if (way.length === 0) return null;
  const late = way.some((move) => isBehind(move, today));
  return <span className={late ? styles.late : undefined}>{copy.onWayOf(way.length, moves.length)}</span>;
}

interface ItemProps {
  readonly list: Listing;
  readonly item: ItemMoves;
  readonly opened: ReturnType<typeof useOpened>;
}

function SeveralRows({ list, item: { code, moves, first }, opened }: ItemProps) {
  const { stock } = list;
  const { open, onToggle } = opened(code);
  return (
    <ExpandRows
      open={open}
      onToggle={onToggle}
      name={open ? itemName(stock, code) : <ItemName stock={stock} code={code} />}
      span={open ? 3 : undefined}
      cells={
        <>
          {!open && (
            <>
              <td>{placesOf(moves.map(leaves))}</td>
              <td>{placesOf(moves.map(reaches))}</td>
            </>
          )}
          <td className={classes(FIGURE, styles.sum)}>{amountIn(stock, moves)}</td>
          <td className={styles.sum}>
            <Day day={first} today={stock.today} />
          </td>
          <td className={givesWay(WAY)}>{!open && <WayOfSeveral moves={moves} today={stock.today} />}</td>
          {mayAct(list) && <td className={ACTIONS} />}
        </>
      }
    >
      {moves.map((move) => (
        <ExpandedRow
          key={move.id}
          head={<VisuallyHidden>{copy.kinds[move.kind]}</VisuallyHidden>}
          cells={<MoveCells list={list} move={move} />}
        />
      ))}
    </ExpandRows>
  );
}

function ItemRows(props: ItemProps) {
  const { list, item } = props;
  const [only, ...rest] = item.moves;
  if (only === undefined || rest.length > 0) return <SeveralRows {...props} />;
  return (
    <tbody>
      <tr>
        <th scope="row" className={styles.lone}>
          <ItemName stock={list.stock} code={item.code} />
        </th>
        <MoveCells list={list} move={only} />
      </tr>
    </tbody>
  );
}

function DeskTable({ items, ...props }: Omit<ItemProps, "item"> & { readonly items: readonly ItemMoves[] }) {
  const { columns } = copy;
  return (
    <TableScroll labelledBy="stock-to-send">
      <Table fixed>
        <thead>
          <tr>
            <th scope="col">{columns.item}</th>
            <th scope="col" className={styles.from}>
              {columns.from}
            </th>
            <th scope="col" className={styles.to}>
              {columns.to}
            </th>
            <th scope="col" className={classes(FIGURE, styles.amount)}>
              {columns.amount}
            </th>
            <th scope="col" className={styles.day}>
              {columns.needed}
            </th>
            <th scope="col" className={classes(givesWay(WAY), styles.way)}>
              {columns.way}
            </th>
            {mayAct(props.list) && (
              <th scope="col" className={classes(ACTIONS, styles.acts)}>
                {columns.action}
              </th>
            )}
          </tr>
        </thead>
        {items.map((item) => (
          <ItemRows key={item.code} {...props} item={item} />
        ))}
      </Table>
    </TableScroll>
  );
}

const kindOf = (move: Move): string => copy.kinds[waits(move) ? move.kind : "way"];

function MovesList({ list, moves }: { readonly list: Listing; readonly moves: readonly Move[] }) {
  const { stock } = list;
  const cityOf = ({ to, need }: Move) => stock.places.find((each) => each.id === to?.id)?.city ?? need?.city ?? "";
  const narrowed = useTableView(
    moves,
    [
      { label: copy.city, choice: cityOf },
      { label: copy.columns.action, choice: kindOf },
    ],
    { search: (move) => `${itemName(stock, move.consumable_code)} ${leaves(move)} ${reaches(move)}` },
  );
  const table = useTableView(byItem(narrowed.matched), []);
  const cards = useIsBelowDesk();
  const opened = useOpened(openFirst(byItem(moves), stock.today, cards ? OPEN_WITHIN.cards : OPEN_WITHIN.table));
  const drawn = { list, items: table.shown, opened };
  return (
    <>
      <Narrowing view={narrowed} label={copy.narrow} />
      {cards ? <ToSendCards {...drawn} /> : <DeskTable {...drawn} />}
      {narrowed.matching === 0 ? <TableEnd view={narrowed} /> : <TableEnd view={table} />}
    </>
  );
}

/** Each fit no hair patch is known for, a line, linked to its client for those who may open them. */
function Unmatched({ fits, className }: { fits: StockToSend["unmatched"]; className: string | undefined }) {
  const opens = useAccess().mayCall("GET /api/clients");
  if (fits.length === 0) return null;
  return (
    <ul className={className}>
      {fits.map((fit) => {
        const why = copy.unmatched[fit.why];
        return (
          <li key={fit.appointment_id}>
            {copy.fit(dispatch.typeNames[fit.type], indiaDate(fit.window_start), fit.city)}:{" "}
            {opens ? <OpsLink to={personPath(fit.person_id)}>{why}</OpsLink> : why}
          </li>
        );
      })}
    </ul>
  );
}

function Listed({ list, value }: { readonly list: Listing; readonly value: StockToSend }) {
  const cards = useIsBelowDesk();
  return (
    <>
      {!cards && <Unmatched fits={value.unmatched} className={styles.fitsAbove} />}
      {value.moves.length === 0 ? (
        <EmptyState look="panel" line={copy.none(value.days)} />
      ) : (
        <>
          <MovesList list={list} moves={value.moves} />
          {value.enough > 0 && <p className={styles.enough}>{copy.enough(value.enough, value.days)}</p>}
        </>
      )}
      {cards && <Unmatched fits={value.unmatched} className={styles.fitsBeneath} />}
    </>
  );
}

export function ToSend(props: {
  readonly stock: Stock;
  readonly onChanged: (stock: Stock) => void;
  readonly onSaid: (words: string) => void;
}) {
  const { stock } = props;
  const { mayCall } = useAccess();
  const [loaded, retry] = useLoad(stockApi.toSend);
  const heading = useRef<HTMLHeadingElement>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [, once] = useOneAtATime();
  const transfer = stock.in_transit.find((each) => each.id === receiving);
  /** The transfers received or sent back here: each row goes with its answer, not with the list's next read. */
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  // The row's buttons go with it: the keyboard goes on to the title.
  const onSettled = (id: string, next: Stock) => {
    setSettled((was) => new Set([...was, id]));
    props.onChanged(next);
    goOnFrom(() => heading.current);
  };
  const sendBack = (id: string) =>
    once(async () => {
      setFailure(null);
      const answer = await stockApi.sendBack(id);
      if (answer.ok) onSettled(id, answer.body);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  const list: Listing = {
    stock,
    mayCall,
    onReceive: ({ sent }) => {
      setReceiving(sent?.transfer_id ?? null);
    },
    onSendBack: ({ sent }) => {
      if (sent !== null) void sendBack(sent.transfer_id);
    },
  };
  const moves =
    loaded.state === "loaded" ? loaded.value.moves.filter(({ sent }) => !settled.has(sent?.transfer_id ?? "")) : [];
  const counts = copy.counts(countsOf(moves));
  // The tab's count is a read of its own, and may have failed with this one.
  const readAgain = () => {
    retry();
    dataChanged();
  };
  return (
    <Panel
      titleId="stock-to-send"
      title={copy.title}
      headingRef={heading}
      {...(counts === "" ? {} : { count: <>{counts}</> })}
    >
      {failure !== null && <Refusal className={form.error} said={errorText(stockTransit.errors, failure)} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={readAgain} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Listed list={list} value={{ ...loaded.value, moves }} />}
      {transfer !== undefined && (
        <Suspense fallback={null}>
          <ReceivingDrawer
            key={transfer.id}
            stock={stock}
            transfer={transfer}
            onDone={(next) => {
              setReceiving(null);
              if (next === null) return;
              onSettled(transfer.id, next);
              props.onSaid(stockTransit.received);
            }}
          />
        </Suspense>
      )}
    </Panel>
  );
}
