// What a transfer or an order says in Stock's "To send" list, the same in a table's row (./ToSend.tsx) and on a card
// (./ToSendCards.tsx): the places at its ends, the day it is needed, how it is on its way, and what can be done with it,
// as On hand's rows have it too (./OnHand.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { ACTIONS, CellDetail, RowActions } from "@maneman/ui/Table";
import { NoValue } from "@maneman/ui/NoValue";
import { rowPath } from "@maneman/ui/target";
import { WholeWords } from "@maneman/ui/WholeWords";
import { indiaDate } from "@maneman/web-kit/dates";
import { dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { Stock } from "../api.ts";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { stockTransit } from "../content/stock-transit.ts";
import { OpsLink } from "../frame/Shell.tsx";
import type { Access } from "../lib/access.ts";
import { staffName } from "../lib/who.ts";
import { skuOf } from "./holdings.ts";
import { mayRecordAt } from "./StockForm.tsx";
import { canDo, comesTooLate, daysTo, isLate, isPlaced, isUnlisted, waits, type Move } from "./to-send.ts";
import styles from "./to-send.module.css";

/** What each row reads of the page, and what its buttons do. */
export interface Listing {
  readonly stock: Stock;
  readonly mayCall: Access["mayCall"];
  readonly onReceive: (move: Move) => void;
  readonly onSendBack: (move: Move) => void;
  /** Opens the drawer on these, filled in. */
  readonly onSend: (moves: readonly Move[]) => void;
}

/** Whether they may send or order anything, so whether the rows have buttons. */
export const mayAct = ({ mayCall }: Listing): boolean =>
  mayCall("POST /api/stock/transfers") || mayCall("POST /api/purchase-orders");

const nameOf = (stock: Stock, code: string): string =>
  stock.consumables.find((each) => each.code === code)?.name ?? code;

/** An item's name on one line's run: "Bonding glue"; "Mane Man Active · 7 × 5 in · #1B · 0% grey · 120% density". */
export const itemName = (stock: Stock, code: string): string => keptWhole(dotsKept(nameOf(stock, code)));

/** The same in a column: a hair patch's name, and what it is made to beneath it, two of its measures a line. */
export function ItemName({ stock, code }: { readonly stock: Stock; readonly code: string }) {
  const [name = "", ...made] = nameOf(stock, code).split(" · ");
  return (
    <>
      <WholeWords text={keptWhole(name)} />
      {[made.slice(0, 2), made.slice(2)]
        .filter((two) => two.length > 0)
        .map((two) => (
          <CellDetail key={two.join()}>{keptWhole(dotsKept(two.join(" · ")))}</CellDetail>
        ))}
    </>
  );
}

/** What they come to; null where any is out of their reach, whose amount they are not told. */
export function amountIn(stock: Stock, moves: readonly Move[]): string | null {
  const amounts = moves.flatMap(({ amount }) => amount ?? []);
  if (amounts.length < moves.length) return null;
  return copy.amount(
    amounts.reduce((sum, amount) => sum + amount, 0),
    skuOf(stock, moves[0]?.consumable_code ?? ""),
  );
}

/** The same in a table's cell. */
export const Amount = ({ stock, moves }: { readonly stock: Stock; readonly moves: readonly Move[] }) =>
  amountIn(stock, moves) ?? <NoValue />;

/** Where a move leaves: a place, or the supplier it is ordered from. */
export function leaves(move: Move): string {
  if (move.kept_back !== null) return copy.keptBack[move.kept_back];
  return (move.kind === "order" ? move.supplier?.name : move.from?.name) ?? copy.unlisted;
}
export const reaches = (move: Move): string => move.to?.name ?? copy.nobody;

/** An order's quiet line: "Order, takes 14 days", in red where that is longer than there is. */
function OrderLine({ move, today }: { readonly move: Move; readonly today: string }) {
  return (
    <CellDetail>
      {copy.kinds.order}
      {waits(move) && move.lead_days !== null && (
        <>
          {", "}
          <span className={comesTooLate(move, today) ? styles.late : undefined}>{copy.takes(move.lead_days)}</span>
        </>
      )}
    </CellDetail>
  );
}

/** Where it leaves, and what is there and left after it, or how long the supplier takes. */
export function From({ stock, move }: { readonly stock: Stock; readonly move: Move }) {
  if (move.kept_back !== null) return leaves(move);
  if (isUnlisted(move)) return <span className={styles.late}>{copy.unlisted}</span>;
  return (
    <>
      {leaves(move)}
      {move.kind === "order" && <OrderLine move={move} today={stock.today} />}
      {move.kind === "transfer" && waits(move) && move.there !== null && move.amount !== null && (
        <CellDetail>{copy.there(move.there, move.amount, skuOf(stock, move.consumable_code))}</CellDetail>
      )}
    </>
  );
}

/** Where it goes, and what is held there, or in its city, of what the visits need. */
export function To({ stock, move }: { readonly stock: Stock; readonly move: Move }) {
  const { need } = move;
  return (
    <>
      {reaches(move)}
      {need !== null && (
        <CellDetail>
          {copy.has(need, need.of === "city" ? need.city : null, skuOf(stock, move.consumable_code))}
        </CellDetail>
      )}
    </>
  );
}

/** "Today", or "Fri 3 Jan 2031", whose year alone may go to a second line: the column has no room for the whole. */
export function dayWord(day: string, today: string): string {
  const days = daysTo(day, today);
  if (days === 0) return copy.today;
  return days === 1 ? copy.tomorrow : keptWhole(plainDay(day)).replace(/\u00a0(?=\d{4}$)/, " ");
}

/** Its day is today, or past. */
export const isDue = (day: string | null, today: string): boolean => day !== null && day <= today;

/** The day it is needed, in red from the day itself. */
export function Day({ day, today }: { readonly day: string | null; readonly today: string }) {
  if (day === null) return <NoValue />;
  return <span className={isDue(day, today) ? styles.late : undefined}>{dayWord(day, today)}</span>;
}

const sentOn = (move: Move): string | null => (move.sent === null ? null : indiaDate(move.sent.at));

export const isBehind = (move: Move, today: string): boolean => isLate(move, sentOn(move), today);

interface Way {
  readonly said: string;
  readonly under: string | null;
}

function orderWay(order: NonNullable<Move["order"]>, late: boolean, today: string): Way {
  if (order.state === "drafted") return { said: copy.draft, under: staffName(order.drafted_by) };
  if (!isPlaced(order)) return { said: copy.approved, under: null };
  if (order.expected_on === null) return { said: copy.ordered, under: null };
  const due = copy.due(order.expected_on);
  return late ? { said: copy.late(-daysTo(order.expected_on, today)), under: due } : { said: due, under: null };
}

function wayOf(move: Move, today: string): Way | null {
  const late = isBehind(move, today);
  if (move.order !== null) return orderWay(move.order, late, today);
  const day = sentOn(move);
  if (move.sent === null || day === null) return null;
  const under = move.sent.by === null ? null : staffName(move.sent.by);
  if (late) return { said: copy.sentAgo(-daysTo(day, today)), under };
  return { said: day === today ? copy.sentToday : copy.sentOn(day), under };
}

/** Whether they are told how it is on its way: not of an order out of their reach. */
export const saysWay = (move: Move): boolean => move.sent !== null || move.order !== null;

/** How it is on its way: when it was sent, or is due, and by whom; in red once it is late. Nothing while it waits. */
export function OnItsWay({ move, today }: { readonly move: Move; readonly today: string }) {
  const way = wayOf(move, today);
  if (way === null) return null;
  return (
    <>
      <span className={isBehind(move, today) ? styles.late : undefined}>{way.said}</span>
      {way.under !== null && <CellDetail>{way.under}</CellDetail>}
    </>
  );
}

/** One thing to do with a move, or a page to do it on. */
export type Act =
  | { readonly words: string; readonly to: string }
  | {
      readonly words: string;
      readonly label: string;
      readonly icon: string;
      /** What the row asks for, not a second thought about what is on its way. */
      readonly main?: true;
      readonly press: () => void;
    };

/** A place their role records stock at: a transfer is received where it goes, and sent back from where it left. */
const records = (stock: Stock, place: Move["from"]): boolean => place !== null && mayRecordAt(stock, place.id);

/** Whether they may send or order one: a transfer between places their role records at, or where its end is to choose. */
export function maySend({ stock, mayCall }: Listing, move: Move): boolean {
  if (!canDo(move)) return false;
  if (move.kind === "order") return mayCall("POST /api/purchase-orders");
  return (
    mayCall("POST /api/stock/transfers") && records(stock, move.from) && (move.to === null || records(stock, move.to))
  );
}

/** Opens the drawer on these, said as the first of them. */
function sendAct(list: Listing, move: Move, moves: readonly Move[] = [move]): Act {
  const what = itemName(list.stock, move.consumable_code);
  const order = move.kind === "order";
  return {
    words: copy.kinds[move.kind],
    label: order ? copy.orderLabel(what, leaves(move)) : copy.transferLabel(what, reaches(move)),
    icon: order ? VERBS.order : VERBS.transfer,
    main: true,
    press: () => {
      list.onSend(moves);
    },
  };
}

/**
 * What they may do with one: send or order it; receive it or send it back, or open its order; for an item no supplier
 * lists, Suppliers.
 */
export function actsOf(list: Listing, move: Move): readonly Act[] {
  if (!mayAct(list) || move.kept_back !== null) return [];
  const { mayCall } = list;
  if (move.order !== null) {
    return mayCall("GET /api/purchase-orders")
      ? [{ words: copy.openOrder, to: rowPath("/purchasing", "order", move.order.id) }]
      : [];
  }
  if (isUnlisted(move)) {
    return mayCall("GET /api/suppliers") ? [{ words: copy.suppliers, to: "/suppliers" }] : [];
  }
  if (move.sent === null) return maySend(list, move) ? [sendAct(list, move)] : [];
  const what = itemName(list.stock, move.consumable_code);
  const acts: Act[] = [];
  if (mayCall("POST /api/stock/transfers/{id}/receive") && records(list.stock, move.to)) {
    acts.push({
      words: stockTransit.receive,
      label: stockTransit.receiveLabel(what, reaches(move)),
      icon: VERBS.receive,
      press: () => {
        list.onReceive(move);
      },
    });
  }
  if (mayCall("POST /api/stock/transfers/{id}/send-back") && records(list.stock, move.from)) {
    acts.push({
      words: stockTransit.sendBack,
      label: stockTransit.sendBackLabel(what, leaves(move)),
      icon: VERBS.giveBack,
      press: () => {
        list.onSendBack(move);
      },
    });
  }
  return acts;
}

/** The one thing to do about a place that is low or out: all it asks for, in one drawer. */
export function refillActs(list: Listing, moves: readonly Move[]): readonly Act[] {
  const may = moves.filter((move) => maySend(list, move));
  const [first] = may;
  return first === undefined ? moves.slice(0, 1).flatMap((move) => actsOf(list, move)) : [sendAct(list, first, may)];
}

/** A row's buttons and links, in the column of their own. */
export function ActsCell({ acts }: { readonly acts: readonly Act[] }) {
  return (
    <td className={ACTIONS}>
      <RowActions>
        {acts.map((act) =>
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
