// Stock · To send (docs/decisions/0451-what-to-send-or-order.md): what the visits booked need moved or ordered, an item
// at a time, the soonest needed first. An item with one transfer or order is a row; one with several opens to them. What
// is on its way stays until it arrives, to be received or sent back.

import { typeLook } from "@maneman/ui/type";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ChosenPlace, useChoosingRows } from "@maneman/ui/ChosenActions";
import { useOpened } from "@maneman/ui/ExpandRows";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Panel } from "@maneman/ui/Panel";
import { RefusedPress } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { SelectionBar } from "@maneman/ui/SelectionBar";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useTableView } from "@maneman/ui/useTableView";
import { indiaDate } from "@maneman/web-kit/dates";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { Suspense, useRef, useState } from "react";
import type { Stock, StockToSend } from "../api.ts";
import { dispatch } from "../content/dispatch.ts";
import { stockToSend as copy } from "../content/stock-to-send.ts";
import { stockTransit } from "../content/stock-transit.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useAccess, useMayCall } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { useIsBelowDesk } from "../lib/media.ts";
import { mayFollow, personPath } from "../route.ts";
import { Sending, useSending, type PageProps } from "./Sending.tsx";
import { stockApi } from "./stock-api.ts";
import { byItem, countsOf, openFirst, waits, type Move } from "./to-send.ts";
import { itemName, leaves, maySend, reaches, type Listing } from "./to-send-parts.tsx";
import { ToSendCards } from "./ToSendCards.tsx";
import { ToSendTable } from "./ToSendTable.tsx";
import styles from "./to-send.module.css";

/** The drawer that counts a transfer in, which few visits to the page open. */
const ReceivingDrawer = lazyScreen(() => import("./ReceivingDrawer.tsx").then((module) => module.ReceivingDrawer));

/** An item's rows are open at first where one is needed within so many days: a card is taller than a row. */
const OPEN_WITHIN = { table: 7, cards: 1 };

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
  const may = (move: Move) => maySend(list, move);
  const choosing = useChoosingRows(
    table.shown.flatMap((item) => item.moves),
    (move) => move.id,
    cards || !moves.some(may) ? null : may,
  );
  const { chosen, selection } = choosing;
  return (
    <>
      <Narrowing view={narrowed} label={copy.narrow} />
      <ChosenPlace count={chosen.length}>
        {chosen.length > 0 && (
          <SelectionBar inPanel count={chosen.length} onClear={selection.clear}>
            <Button
              variant="primary"
              size="control"
              onClick={() => {
                list.onSend(chosen);
              }}
            >
              {copy.chosen(countsOf(chosen))}
            </Button>
          </SelectionBar>
        )}
      </ChosenPlace>
      {cards ? <ToSendCards {...drawn} /> : <ToSendTable {...drawn} choosing={choosing} />}
      {narrowed.matching === 0 ? <TableEnd view={narrowed} /> : <TableEnd view={table} />}
    </>
  );
}

/** Each fit no hair patch is known for, a line, linked to its client for those who may open them. */
function Unmatched({ fits, className }: { fits: StockToSend["unmatched"]; className: string | undefined }) {
  const mayCall = useMayCall();
  if (fits.length === 0) return null;
  return (
    <ul className={className}>
      {fits.map((fit) => {
        const why = copy.unmatched[fit.why];
        const client = personPath(fit.person_id);
        return (
          <li key={fit.appointment_id}>
            {copy.fit(dispatch.typeNames[fit.type], indiaDate(fit.window_start), fit.city)}:{" "}
            {mayFollow(mayCall, client) ? (
              <OpsLink to={client}>{why}</OpsLink>
            ) : (
              <span className={styles.unlinked}>{why}</span>
            )}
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
      {!cards && <Unmatched fits={value.unmatched} className={typeLook("body", styles.fitsAbove)} />}
      {value.moves.length === 0 ? (
        <EmptyState look="panel" done line={copy.none(value.days)} />
      ) : (
        <>
          <MovesList list={list} moves={value.moves} />
          {value.enough > 0 && (
            <p className={typeLook("body", styles.enough)}>{copy.enough(value.enough, value.days)}</p>
          )}
        </>
      )}
      {cards && <Unmatched fits={value.unmatched} className={typeLook("body", styles.fitsBeneath)} />}
    </>
  );
}

/** The transfers received or sent back here: each row goes with its answer, not with the list's next read. */
function useSettling({ stock, onChanged, onSaid }: PageProps, onGone: () => void) {
  const [notSent, setNotSent] = useState<{ readonly move: Move; readonly failure: Failure } | null>(null);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  // Those on their way, each pressed once: another's goes beside it.
  const going = useRef(new Set<string>());
  const onSettled = (id: string, next: Stock) => {
    setSettled((was) => new Set([...was, id]));
    onChanged(next);
    onGone();
  };
  const sendBack = async (move: Move) => {
    const id = move.sent?.transfer_id;
    if (id === undefined || going.current.has(id)) return;
    going.current.add(id);
    setNotSent(null);
    const answer = await stockApi.sendBack(id);
    going.current.delete(id);
    if (!answer.ok) {
      setNotSent({ move, failure: { code: answer.code, fields: answer.fields } });
      return;
    }
    // Sent back but not read again: the page reads for itself after any write.
    onSettled(id, answer.body ?? stock);
    onSaid(stockTransit.sentBack);
  };
  const refusal = notSent !== null && (
    <RefusedPress
      row={itemName(stock, notSent.move.consumable_code)}
      said={errorText(stockTransit.errors, notSent.failure)}
      again={() => void sendBack(notSent.move)}
    />
  );
  return { refusal, settled, onSettled, sendBack };
}

/** A row's transfer as Receive opens it: from the list, as it may have been sent since the page's stock was read. */
function transferOf({ consumable_code, amount, from, to, sent }: Move): Stock["in_transit"][number] | null {
  if (sent === null || amount === null || from === null || to === null) return null;
  const { transfer_id: id, at: sent_at, by } = sent;
  return { id, consumable_code, quantity: amount, from: from.id, to: to.id, sent_at, sent_by: by ?? "" };
}

export function ToSend(props: PageProps) {
  const { stock } = props;
  const { mayCall } = useAccess();
  const read = useLoad(stockApi.toSend);
  const [loaded, retry] = read;
  const heading = useRef<HTMLHeadingElement>(null);
  const [receiving, setReceiving] = useState<ReturnType<typeof transferOf>>(null);
  // The row's buttons go with it: the keyboard goes on to the title.
  const goOn = () => {
    goOnFrom(() => heading.current);
  };
  const { refusal, settled, onSettled, sendBack } = useSettling(props, goOn);
  const sending = useSending(props, read, goOn);
  const list: Listing = {
    stock,
    mayCall,
    onSend: sending.setSending,
    onReceive: (move) => {
      setReceiving(transferOf(move));
    },
    onSendBack: (move) => {
      void sendBack(move);
    },
  };
  const moves =
    loaded.state === "loaded"
      ? loaded.value.moves.filter(
          ({ id, sent }) => !settled.has(sent?.transfer_id ?? "") && !sending.isGone(id, loaded.value.read_at),
        )
      : [];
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
      {refusal}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={readAgain} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Listed list={list} value={{ ...loaded.value, moves }} />}
      <Sending stock={stock} on={sending} />
      {receiving !== null && (
        <Suspense fallback={null}>
          <ReceivingDrawer
            key={receiving.id}
            stock={stock}
            transfer={receiving}
            onDone={(next) => {
              setReceiving(null);
              if (next === null) return;
              onSettled(receiving.id, next);
              props.onSaid(stockTransit.received);
            }}
          />
        </Suspense>
      )}
    </Panel>
  );
}
