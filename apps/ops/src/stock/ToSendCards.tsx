// Stock's "To send" list short of a desktop's width, where its table has no room: a row an item, which opens to a card
// for each of its transfers and orders, its buttons in words along the card's foot.

import { Button } from "@maneman/ui/Button";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import type { useOpened } from "@maneman/ui/ExpandRows";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { type ItemMoves, type Move, waits } from "./to-send.ts";
import {
  actsOf,
  amountIn,
  Day,
  dayWord,
  From,
  isDue,
  itemName,
  OnItsWay,
  To,
  type Act,
  type Listing,
} from "./to-send-parts.tsx";
import styles from "./to-send.module.css";

function CardAct({ act }: { readonly act: Act }) {
  if ("to" in act) return <OpsLink to={act.to}>{act.words}</OpsLink>;
  return (
    <Button
      variant={act.main === true ? "primary" : "outline"}
      size="control"
      className={styles.full}
      aria-label={act.label}
      onClick={act.press}
    >
      {act.words}
    </Button>
  );
}

/** One transfer or order: its day, where it has one and the item has several, as the item's own row says it otherwise. */
function Card(props: { readonly list: Listing; readonly move: Move; readonly dated: boolean }) {
  const { list, move, dated } = props;
  const { stock } = list;
  const acts = actsOf(list, move);
  return (
    <li className={styles.card}>
      <p className={styles.cardTop}>
        <span>{copy.asked(move.kind, amountIn(stock, [move]))}</span>
        {dated && <Day day={move.needed_on} today={stock.today} />}
      </p>
      <dl className={styles.ends}>
        <dt>{copy.columns.from}</dt>
        <dd>
          <From stock={stock} move={move} />
        </dd>
        <dt>{copy.columns.to}</dt>
        <dd>
          <To stock={stock} move={move} />
        </dd>
      </dl>
      {(acts.length > 0 || !waits(move)) && (
        <div className={styles.cardFoot}>
          {!waits(move) && (
            <div>
              <OnItsWay move={move} today={stock.today} />
            </div>
          )}
          {acts.length > 0 && (
            <div className={acts.length > 1 ? styles.two : undefined}>
              {acts.map((act) => (
                <CardAct key={act.words} act={act} />
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function ToSendCards(props: {
  readonly list: Listing;
  readonly items: readonly ItemMoves[];
  readonly opened: ReturnType<typeof useOpened>;
}) {
  const { list, items, opened } = props;
  const { stock } = list;
  return (
    <ListRows label={copy.title} inPanel className={styles.items}>
      {items.map(({ code, moves, first }) => {
        const { open, onToggle } = opened(code);
        const name = itemName(stock, code);
        const saidByCards = open && moves.length > 1;
        return [
          <ListRow
            key={code}
            title={name}
            wrap
            {...(open ? {} : { meta: amountIn(stock, moves) })}
            {...(saidByCards || first === null ? {} : { end: dayWord(first, stock.today) })}
            endTone={isDue(first, stock.today) ? "error" : "plain"}
            opened={open}
            onClick={onToggle}
          />,
          open && (
            <li key={`${code}/moves`} className={styles.beneath}>
              <ul className={styles.cards} aria-label={name}>
                {moves.map((move) => (
                  <Card key={move.id} list={list} move={move} dated={moves.length > 1 && move.needed_on !== null} />
                ))}
              </ul>
            </li>
          ),
        ];
      })}
    </ListRows>
  );
}
