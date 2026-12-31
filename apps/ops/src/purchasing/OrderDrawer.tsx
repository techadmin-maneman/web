// One purchase order in the right drawer (docs/decisions/0166-purchase-orders.md), opened by its row, by a link to it, or
// just drafted: its lines, total and receipts, and at its foot what can be done with it now (./OrderActs.tsx). One the
// list leaves out is read by itself, into the same drawer.

import { skusOf } from "@maneman/web-kit/figures";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading, PanelMissing } from "@maneman/ui/States";
import { columnWidth, type ColumnWidth, FIGURE, RowHead, Table } from "@maneman/ui/Table";
import { errorText } from "@maneman/web-kit/refusal";
import { inCurrency } from "@maneman/web-kit/money";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { unread, useLoad } from "@maneman/ui/useLoad";
import { useAccess } from "../lib/access.ts";
import { inTime, mayBeIn } from "../lib/may-be-in.ts";
import { lineName, totalWords } from "./order-words.ts";
import styles from "./purchasing.module.css";
import { AskStep, hasMovedOn, OrderFoot, useCan, type Asks, type Step } from "./OrderActs.tsx";
import { OrderSheet } from "./OrderSheet.tsx";
import { ReceiptList } from "./ReceiptList.tsx";
import { ReceiveForm } from "./ReceiveForm.tsx";
import type { Order, Orders } from "./types.ts";
import { useFoundReceipt } from "./useReceipt.ts";
import { ValueRow } from "@maneman/ui/ValueRow";
import { purchasingApi } from "./purchasing-api.ts";
import { textLinkLook } from "@maneman/ui/TextLink";
import { OpsLink } from "../frame/Shell.tsx";
import { clientPath } from "../route.ts";

/** An order's lines by what each column holds: the item, the quantity, the price of each and the line's total. */
const LINE_WIDTHS: readonly (ColumnWidth | undefined)[] = [undefined, "count", "amount", "amount"];

/** The order's lines: what, how many, at what price each, and each line's total. */
function LinesTable({ orders, order }: { orders: Orders; order: Order }) {
  const listed = (line: Order["lines"][number]) =>
    orders.consumables.find((each) => each.code === line.consumable_code);
  return (
    <Table>
      <thead>
        <tr>
          {copy.order.lines.map((column, at) => (
            <th key={column} scope="col" className={columnWidth(LINE_WIDTHS[at])}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {order.lines.map((line) => (
          <tr key={line.id}>
            <RowHead>{keptWhole(lineName(orders, line))}</RowHead>
            <td className={FIGURE}>{skusOf(line.quantity, listed(line) ?? { sku: "" })}</td>
            <td className={FIGURE}>{inCurrency(line.unit_price, order.currency)}</td>
            <td className={FIGURE}>{inCurrency(line.unit_price * line.quantity, order.currency)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** The custom order it is for, leading to its client for one who may see them. */
function CustomFor({ custom }: { custom: NonNullable<Order["custom_order"]> }) {
  const words = copy.customFor(custom.number, custom.person_name);
  if (custom.person_id === null) return <Note>{words}</Note>;
  return (
    <Note>
      <OpsLink className={textLinkLook({ compact: true })} to={clientPath(custom.person_id, "pieces")}>
        {words}
      </OpsLink>
    </Note>
  );
}

/** Where the order stands: "Drafted · Expected 21 Sep". */
const standingOf = (order: Order): string =>
  dotted(
    copy.states[order.state],
    order.state === "drafted" && order.approved_by !== null ? copy.awaitingSecond : null,
    order.expected_on === null ? null : copy.order.expected(plainDate(order.expected_on)),
    order.cancel_reason === null ? null : copy.order.cancelledWhy(order.cancel_reason),
  );

/** Whether the caller may act where the order is delivered: receive it there, or send it elsewhere. */
const actsAt = (orders: Orders, order: Order): boolean =>
  orders.acts_at === null || orders.acts_at.includes(order.delivery_place_id);

/**
 * Where the order is delivered and received, changed where it reads until something of it arrives: while drafted by
 * whoever may draft, once approved only by whoever may approve, and only by one who acts where it is delivered.
 */
function DeliveredTo(props: { order: Order; orders: Orders; onMoved: (orders: Orders) => void }) {
  const { order, orders } = props;
  const access = useAccess();
  const drafted = order.state === "drafted";
  const open = drafted || order.state === "approved" || order.state === "sent";
  const mayChange =
    open &&
    access.mayCall("POST /api/purchase-orders/{id}/place") &&
    actsAt(orders, order) &&
    (drafted || access.mayCall("POST /api/purchase-orders/{id}/approve"));
  const places = orders.delivery_places.filter((each) => each.active || each.id === order.delivery_place_id);
  const place = places.find((each) => each.id === order.delivery_place_id);
  const errors = {
    ...copy.errors,
    not_permitted: drafted ? copy.errors.not_permitted : copy.draft.approvedOnly,
    delivery_place_id: copy.draft.noAddress(place?.name ?? ""),
  };
  return (
    <div className={form.record}>
      <ValueRow
        kind="choice"
        label={copy.draft.deliveredTo}
        value={order.delivery_place_id}
        choices={places.map((each) => [each.id, each.name] as const)}
        mayChange={mayChange}
        save={async (chosen) => {
          const answer = await purchasingApi.moveDelivery(order.id, chosen);
          if (!answer.ok) {
            const named = places.find((each) => each.id === chosen)?.name ?? "";
            return errorText({ ...errors, delivery_place_id: copy.draft.noAddress(named) }, answer);
          }
          props.onMoved(answer.body);
          return null;
        }}
      />
    </div>
  );
}

/** An order, and the answer it came in. */
interface Read {
  readonly orders: Orders;
  readonly order: Order;
}

const inAnswer = (orders: Orders, id: string): Read | null => {
  const order = orders.orders.find((each) => each.id === id);
  return order === undefined ? null : { orders, order };
};

interface Props {
  readonly id: string;
  /** The page's list, which may leave this one out. */
  readonly orders: Orders;
  /** The list as an act or a read left it. */
  readonly onOrders: (orders: Orders) => void;
  readonly onSaid: (words: string) => void;
  readonly onClose: () => void;
}

/**
 * The order from the list, else read by itself. It is shown as last read while it goes from one to the other, so its
 * drawer never empties under what someone is doing in it.
 */
function useOrder({ id, orders, onOrders }: Props) {
  const listed = inAnswer(orders, id);
  const isListed = listed !== null;
  const [own, retry, setOwn] = useLoad(
    useCallback(() => (isListed ? unread() : purchasingApi.orders({ id })), [id, isListed]),
  );
  const found = listed ?? (own.state === "loaded" ? inAnswer(own.value, id) : null);
  const [last, setLast] = useState(found);
  if (found !== null && found.order !== last?.order) setLast(found);
  /** The order read again: null where no answer came, or it is no longer there to read. */
  const readAgain = async (): Promise<Read | null> => {
    const answer = await purchasingApi.orders(isListed ? {} : { id });
    if (!answer.ok) return null;
    if (isListed) onOrders(answer.body);
    else setOwn(answer.body);
    return inAnswer(answer.body, id);
  };
  /** The list as an act answered it, the order itself read again where the list leaves it out. */
  const take = async (next: Orders) => {
    onOrders(next);
    if (!isListed && inAnswer(next, id) === null) await inTime(readAgain());
  };
  return { read: found ?? last, own, retry, readAgain, take };
}

const whyId = (titleId: string): string => `${titleId}-why`;

/**
 * Moves the keyboard to the drawer's title once what was pressed has gone from it, each time it is called, and brings
 * into view why the act was refused: the order's own part is hidden until its step has gone.
 */
function useToTitle(titleId: string): () => void {
  const [times, setTimes] = useState(0);
  useEffect(() => {
    if (times === 0) return undefined;
    // After the step or the question has given it back to the button that opened it.
    const frame = requestAnimationFrame(() => {
      const title = document.getElementById(titleId);
      if (title === null) return;
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
      document.getElementById(whyId(titleId))?.scrollIntoView({ block: "nearest" });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [times, titleId]);
  return () => {
    setTimes((was) => was + 1);
  };
}

const supplierOf = ({ orders, order }: Read): string =>
  orders.suppliers.find((each) => each.id === order.supplier_id)?.name ?? order.supplier_id;

const titleOf = (read: Read): string => `${copy.number(read.order.number)} · ${supplierOf(read)}`;

export function OrderDrawer(props: Props) {
  const titleId = useId();
  const toTitle = useToTitle(titleId);
  const { read, own, retry, readAgain, take } = useOrder(props);
  const tryAgain = () => {
    retry();
    toTitle();
  };
  // One drawer from the first, so it never closes and opens again as the order comes.
  return (
    <Drawer
      wide
      title={read === null ? copy.sheet.title : titleOf(read)}
      titleId={titleId}
      sub={read === null ? undefined : standingOf(read.order)}
      onClose={props.onClose}
    >
      {read === null && own.state === "loading" && <PanelLoading />}
      {read === null && own.state === "failed" && <PanelFailed onRetry={tryAgain} requestId={own.requestId} />}
      {read === null && own.state === "loaded" && <PanelMissing line={copy.sheet.missing} />}
      {read !== null && <OpenOrder {...props} {...read} titleId={titleId} readAgain={readAgain} take={take} />}
    </Drawer>
  );
}

type OpenProps = Props & Read & Pick<ReturnType<typeof useOrder>, "readAgain" | "take"> & { readonly titleId: string };

/** The step the drawer is at, what its act's answer does, and why the last one was refused. */
function useStepOf({ orders, order, titleId, readAgain, take, onSaid }: OpenProps) {
  const can = useCan(order, actsAt(orders, order));
  const [step, setStep] = useState<Step | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const toTitle = useToTitle(titleId);
  // Gone once the order can no longer take it; what is typed of a receipt stays, for the API to say.
  if (step !== null && step !== "receive" && !can.steps.includes(step)) setStep(null);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  // `asSaid` is told as the words are drawn: with the drawer gone, nothing is said, for the next look to say.
  const done = async (next: Orders | null, said: string, asSaid?: () => void) => {
    // Written, and the orders not read after it: the drawer reads its own again.
    await (next === null ? inTime(readAgain()) : take(next));
    if (asSaid !== undefined && !isHere.current) return;
    asSaid?.();
    setStep(null);
    onSaid(said);
    toTitle();
  };
  /** What was asked is over, with why: the order read again since, or as `next` has it. */
  const movedOn = async (why: string, next: Orders | null = null, asSaid?: () => void) => {
    if (next !== null) await take(next);
    if (asSaid !== undefined && !isHere.current) return;
    asSaid?.();
    setStep(null);
    setRefused(why);
    toTitle();
  };
  // Said over whatever step is open, which stays.
  useFoundReceipt({ order, readAgain }, step === "receive", (isTheOne) => {
    if (isTheOne) onSaid(copy.receive.done);
    else setRefused(copy.receive.earlierIn);
  });
  const acts: Asks = async (sent, said) => {
    const answer = await sent;
    if (answer.ok) {
      await done(answer.body, said);
      return null;
    }
    const why = errorText(copy.errors, answer);
    if (hasMovedOn(answer.code)) {
      await inTime(readAgain());
      await movedOn(why);
      return null;
    }
    if (mayBeIn(answer.code)) void readAgain();
    return why;
  };
  return {
    ...{ can, step, refused, done, movedOn, acts },
    open: (next: Step) => {
      setRefused(null);
      setStep(next);
    },
    back: () => {
      setStep(null);
    },
  };
}

function OpenOrder(props: OpenProps) {
  const { orders, order, readAgain, take } = props;
  const { can, step, refused, done, movedOn, acts, open, back } = useStepOf(props);
  const [printing, setPrinting] = useState(false);
  return (
    <>
      {order.custom_order !== null && <CustomFor custom={order.custom_order} />}
      <DeliveredTo order={order} orders={orders} onMoved={(next) => void take(next)} />
      <LinesTable orders={orders} order={order} />
      <Note>{totalWords(order.total - order.gst, order.gst, order.currency)}</Note>
      {can.firstWasMine && <Note>{copy.order.yoursFirst}</Note>}
      <ReceiptList orders={orders} order={order} />
      {/* No Refusal: one that says the order has changed reads the whole page again, and this drawer with it. */}
      {refused !== null && (
        <Notice tone="bad" live id={whyId(props.titleId)} className={styles.refused}>
          {refused}
        </Notice>
      )}
      {step !== null && step !== "receive" && (
        <AskStep key={step} step={step} order={order} supplier={supplierOf(props)} acts={acts} onNo={back} />
      )}
      {step === "receive" && (
        <DrawerStep title={copy.receive.open} sub={titleOf(props)} onBack={back}>
          <ReceiveForm orders={orders} order={order} onReceived={done} onMovedOn={movedOn} readAgain={readAgain} />
        </DrawerStep>
      )}
      <ActionBar>
        <OrderFoot
          order={order}
          can={can}
          onStep={open}
          onPrint={() => {
            setPrinting(true);
          }}
        />
      </ActionBar>
      {printing && (
        <OrderSheet
          orders={orders}
          order={order}
          onPrinted={() => {
            setPrinting(false);
          }}
        />
      )}
    </>
  );
}
