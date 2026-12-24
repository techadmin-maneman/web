// Stock's "To send" list as a desktop's table (./ToSend.tsx): an item with one transfer or order is a row; one with
// several opens to them. Each that can be sent or ordered has a box, and an item's own box takes all of its.

import { RowButton } from "@maneman/ui/Button";
import { ChooseHead, ChooseRow, type ChoosingRows } from "@maneman/ui/ChosenActions";
import { classes } from "@maneman/ui/classes";
import { ExpandedRow, ExpandRows, type useOpened } from "@maneman/ui/ExpandRows";
import { Checkbox } from "@maneman/ui/Field";
import { ACTIONS, CellDetail, CHOOSE, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { tables } from "@maneman/ui/words";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { waits, type ItemMoves, type Move } from "./to-send.ts";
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
import styles from "./to-send.module.css";

/** How it is on its way goes beneath the day it is needed as the table narrows. */
const WAY = "early";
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
  readonly choosing: ChoosingRows<Move>;
  readonly item: ItemMoves;
  readonly opened: ReturnType<typeof useOpened>;
}

const choiceOf = ({ stock }: Listing, move: Move): string =>
  copy.drawer.ends(itemName(stock, move.consumable_code), reaches(move));

/** The box of an item's row: ticked with all beneath it that can be, half ticked with some. */
function ItemBox({ list, choosing, item: { code, moves } }: Omit<ItemProps, "opened">) {
  if (choosing.columns === 0) return null;
  const { selection } = choosing;
  const reached = moves.filter(choosing.may);
  const left = reached.filter(({ id }) => !selection.selected.has(id));
  return (
    <td className={CHOOSE}>
      {reached.length > 0 && (
        <Checkbox
          aria-label={tables.choose(itemName(list.stock, code))}
          checked={left.length === 0}
          some={left.length > 0 && left.length < reached.length}
          onChange={() => {
            for (const { id } of left.length === 0 ? reached : left) selection.toggle(id, false);
          }}
        />
      )}
    </td>
  );
}

function SeveralRows({ list, choosing, item, opened }: ItemProps) {
  const { code, moves, first } = item;
  const { stock } = list;
  const { open, onToggle } = opened(code);
  return (
    <ExpandRows
      open={open}
      onToggle={onToggle}
      before={<ItemBox list={list} choosing={choosing} item={item} />}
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
          before={<ChooseRow choosing={choosing} row={move} name={choiceOf(list, move)} />}
          head={<VisuallyHidden>{copy.kinds[move.kind]}</VisuallyHidden>}
          cells={<MoveCells list={list} move={move} />}
        />
      ))}
    </ExpandRows>
  );
}

function ItemRows(props: ItemProps) {
  const { list, choosing, item } = props;
  const [only, ...rest] = item.moves;
  if (only === undefined || rest.length > 0) return <SeveralRows {...props} />;
  return (
    <tbody>
      <tr>
        <ChooseRow choosing={choosing} row={only} name={choiceOf(list, only)} />
        <th scope="row" className={styles.lone}>
          <ItemName stock={list.stock} code={item.code} />
        </th>
        <MoveCells list={list} move={only} />
      </tr>
    </tbody>
  );
}

export function ToSendTable({ items, ...props }: Omit<ItemProps, "item"> & { readonly items: readonly ItemMoves[] }) {
  const { columns } = copy;
  return (
    <TableScroll labelledBy="stock-to-send">
      <Table fixed>
        <thead>
          <tr>
            <ChooseHead choosing={props.choosing} />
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
