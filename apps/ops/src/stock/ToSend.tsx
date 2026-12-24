// Stock · To send (docs/decisions/0451-what-to-send-or-order.md): what the visits booked need moved or ordered, an item
// at a time, the soonest needed first. An item with one transfer or order is a row; one with several opens to them. What
// is on its way stays until it arrives, to be received or sent back.

import { EmptyState } from "@maneman/ui/EmptyState";
import { ChosenPlace, useChoosingRows } from "@maneman/ui/ChosenActions";
import { useOpened } from "@maneman/ui/ExpandRows";
import form from "@maneman/ui/forms.module.css";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { Panel } from "@maneman/ui/Panel";
import { Refusal } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { SelectionBar } from "@maneman/ui/SelectionBar";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { dataChanged, useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useTableView } from "@maneman/ui/useTableView";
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
import { byItem, countsOf, openFirst, waits, type Move } from "./to-send.ts";
import { itemName, leaves, maySend, reaches, type Listing } from "./to-send-parts.tsx";
import { ToSendCards } from "./ToSendCards.tsx";
import { ToSendTable } from "./ToSendTable.tsx";
import type { Ran } from "./send-run.ts";
import styles from "./to-send.module.css";

/** The drawer that counts a transfer in, which few visits to the page open. */
const ReceivingDrawer = lazyScreen(() => import("./InTransit.tsx").then((module) => module.ReceivingDrawer));
/** The drawer that sends and orders, read once it is opened. */
const SendDrawer = lazyScreen(() => import("./SendDrawer.tsx").then((module) => module.SendDrawer));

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

interface PageProps {
  readonly stock: Stock;
  readonly onChanged: (stock: Stock) => void;
  readonly onSaid: (words: string) => void;
}
type Read = ReturnType<typeof useLoad<StockToSend>>;

/** The transfers received or sent back here: each row goes with its answer, not with the list's next read. */
function useSettling({ onChanged }: PageProps, onGone: () => void) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [, once] = useOneAtATime();
  const onSettled = (id: string, next: Stock) => {
    setSettled((was) => new Set([...was, id]));
    onChanged(next);
    onGone();
  };
  const sendBack = (id: string) =>
    once(async () => {
      setFailure(null);
      const answer = await stockApi.sendBack(id);
      if (answer.ok) onSettled(id, answer.body);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return { failure, settled, onSettled, sendBack };
}

/** The drawer's own: what it is open on, and the list as it leaves it. */
function useSending({ onChanged, onSaid }: PageProps, [loaded, , setList]: Read, onGone: () => void) {
  const [sending, setSending] = useState<readonly Move[] | null>(null);
  /** Those sent where the list did not come after them: each goes from the one still shown, read at `from`. */
  const [gone, setGone] = useState<{ readonly from: string; readonly ids: readonly string[] } | null>(null);
  const onRan = ({ gone: went, drafted, left, list, stock }: Ran) => {
    if (list !== null) setList(list);
    else if (loaded.state === "loaded") {
      const from = loaded.value.read_at;
      setGone((was) => ({ from, ids: [...(was?.from === from ? was.ids : []), ...went.map(({ key }) => key)] }));
    }
    if (stock !== null) onChanged(stock);
    const transfer = went.filter(({ move }) => move.kind === "transfer").length;
    if (went.length > 0) onSaid(copy.drawer.done({ transfer, order: drafted }));
    if (left.length > 0) return;
    setSending(null);
    onGone();
  };
  const isGone = (id: string, readAt: string) => gone?.from === readAt && gone.ids.includes(id);
  return { sending, setSending, onRan, isGone };
}

export function ToSend(props: PageProps) {
  const { stock } = props;
  const { mayCall } = useAccess();
  const read = useLoad(stockApi.toSend);
  const [loaded, retry] = read;
  const heading = useRef<HTMLHeadingElement>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const transfer = stock.in_transit.find((each) => each.id === receiving);
  // The row's buttons go with it: the keyboard goes on to the title.
  const goOn = () => {
    goOnFrom(() => heading.current);
  };
  const { failure, settled, onSettled, sendBack } = useSettling(props, goOn);
  const { sending, setSending, onRan, isGone } = useSending(props, read, goOn);
  const list: Listing = {
    stock,
    mayCall,
    onSend: setSending,
    onReceive: ({ sent }) => {
      setReceiving(sent?.transfer_id ?? null);
    },
    onSendBack: ({ sent }) => {
      if (sent !== null) void sendBack(sent.transfer_id);
    },
  };
  const moves =
    loaded.state === "loaded"
      ? loaded.value.moves.filter(
          ({ id, sent }) => !settled.has(sent?.transfer_id ?? "") && !isGone(id, loaded.value.read_at),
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
      {failure !== null && <Refusal className={form.error} said={errorText(stockTransit.errors, failure)} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={readAgain} requestId={loaded.requestId} />}
      {loaded.state === "loaded" && <Listed list={list} value={{ ...loaded.value, moves }} />}
      {sending !== null && loaded.state === "loaded" && (
        <Suspense fallback={null}>
          <SendDrawer
            stock={stock}
            moves={sending}
            listedAt={loaded.value.read_at}
            onRan={onRan}
            onClose={() => {
              setSending(null);
            }}
          />
        </Suspense>
      )}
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
