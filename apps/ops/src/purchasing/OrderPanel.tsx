// One purchase order beneath the list (docs/decisions/0166-purchase-orders.md): its lines and total, and what can be
// done with it now: approved, by a second manager where it needs one; marked sent; cancelled with why; printed.

import { skusOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { classes } from "@maneman/ui/classes";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { plainDate } from "@maneman/web-kit/plain-date";
import { Panel } from "@maneman/ui/Panel";
import { Button } from "@maneman/ui/Button";
import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Note } from "@maneman/ui/Note";
import { columnWidth, type ColumnWidth, FIGURE, Table } from "@maneman/ui/Table";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { inCurrency } from "@maneman/web-kit/money";
import { useState, type ReactNode } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import form from "@maneman/ui/forms.module.css";
import { useLoad } from "@maneman/ui/useLoad";
import { useAccess, whoami } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { lineName, totalWords } from "./order-words.ts";
import { OrderSheet } from "./OrderSheet.tsx";
import { ReceiveButtons, Receiving } from "./Receiving.tsx";
import type { Order, Orders } from "./types.ts";
import { FormRefusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { ChoiceRow } from "@maneman/ui/RecordRows";
import { FormActions } from "@maneman/ui/FormActions";
import { purchasingApi } from "./purchasing-api.ts";
import { textLinkLook } from "@maneman/ui/TextLink";
import { OpsLink } from "../frame/Shell.tsx";
import { clientPath } from "../route.ts";

type Answer = Awaited<ReturnType<typeof purchasingApi.sendOrder>>;

/**
 * Whether the person signed in may approve the order now, which they may not where they gave its first approval
 * already; and whether they did.
 */
function useApprovable(order: Order): { readonly approvable: boolean; readonly firstWasMine: boolean } {
  const access = useAccess();
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as.toLowerCase() : null;
  const approvedByMe = order.approved_by !== null && order.approved_by.toLowerCase() === me;
  const mayApprove = order.state === "drafted" && access.mayCall("POST /api/purchase-orders/{id}/approve");
  return { approvable: mayApprove && !approvedByMe, firstWasMine: mayApprove && approvedByMe };
}

/** Why the order is cancelled, asked before it is. */
function CancelOrder({
  orderId,
  onCancelled,
  onKeep,
}: {
  orderId: string;
  onCancelled: (answer: Answer) => void;
  onKeep: () => void;
}) {
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const cancel = () =>
    once(async () => {
      setFailure(null);
      const answer = await purchasingApi.cancelOrder(orderId, reason.trim());
      if (answer.ok) onCancelled(answer);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <>
      <Fieldset className={form.fields} legend={copy.order.cancel} legendLook="hidden" disabled={busy}>
        <Field
          label={copy.order.reason}
          className={classes(form.field, form.wide)}
          error={boxError(copy.errors, failure, "reason")}
        >
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.fileX}
          variant="destructive"
          size="small"
          busy={busy}
          disabled={reason.trim() === ""}
          onClick={() => void cancel()}
        >
          {copy.order.confirmCancel}
        </Button>
        <CancelButton keep onClick={onKeep} />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={["reason"]} />
    </>
  );
}

/** The steps the order can take now, and who may take them. */
function Steps({
  order,
  onAnswer,
  receive,
  children,
}: {
  order: Order;
  onAnswer: (answer: Answer, said: string) => void;
  /** Receiving it, beside its other steps (./Receiving.tsx). */
  receive: ReactNode;
  /** What any order may have done to it, after its steps: Print. */
  children: ReactNode;
}) {
  const access = useAccess();
  const { approvable, firstWasMine } = useApprovable(order);
  const [cancelling, setCancelling] = useState(false);
  const keep = () => {
    setCancelling(false);
  };
  const step = async (to: "approve" | "send", said: string) => {
    onAnswer(await (to === "approve" ? purchasingApi.approveOrder(order.id) : purchasingApi.sendOrder(order.id)), said);
  };
  const cancellable =
    ["drafted", "approved", "sent"].includes(order.state) && access.mayCall("POST /api/purchase-orders/{id}/cancel");
  return (
    <>
      <FormActions>
        {approvable && (
          <Button
            icon={ACTION_ICONS.circleCheck}
            variant="primary"
            size="small"
            onClick={() => void step("approve", copy.order.approved)}
          >
            {order.approved_by === null ? copy.order.approve : copy.order.secondApprove}
          </Button>
        )}
        {order.state === "approved" && access.mayCall("POST /api/purchase-orders/{id}/send") && (
          <Button
            icon={ACTION_ICONS.send}
            variant="primary"
            size="small"
            onClick={() => void step("send", copy.order.sent)}
          >
            {copy.order.send}
          </Button>
        )}
        {receive}
        {cancellable && (
          <Button
            icon={ACTION_ICONS.fileX}
            variant="outline"
            size="small"
            onClick={() => {
              setCancelling(true);
            }}
          >
            {copy.order.cancel}
          </Button>
        )}
        {children}
      </FormActions>
      {firstWasMine && <Note>{copy.order.yoursFirst}</Note>}
      {/* Gone once the order is cancelled, or anything else leaves it past cancelling. */}
      {cancelling && cancellable && (
        <FormDrawer title={copy.order.cancel} sub={copy.number(order.number)} onClose={keep}>
          <CancelOrder
            orderId={order.id}
            onCancelled={(answer) => {
              keep();
              onAnswer(answer, copy.order.cancelled);
            }}
            onKeep={keep}
          />
        </FormDrawer>
      )}
    </>
  );
}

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

/** Where the order stands, over its lines, and the custom order it is for where there is one. */
function Standing({ order }: { order: Order }) {
  return (
    <>
      <Note>
        {copy.states[order.state]}
        {order.state === "drafted" && order.approved_by !== null && ` · ${copy.awaitingSecond}`}
        {order.expected_on !== null && ` · ${copy.order.expected(plainDate(order.expected_on))}`}
        {order.cancel_reason !== null && ` · ${copy.order.cancelledWhy(order.cancel_reason)}`}
      </Note>
      {order.custom_order !== null && <CustomFor custom={order.custom_order} />}
    </>
  );
}

/** Whether the caller may act where the order is delivered: receive it there, or send it elsewhere. */
const actsAt = (orders: Orders, order: Order): boolean =>
  orders.acts_at === null || orders.acts_at.includes(order.delivery_place_id);

/**
 * Where the order is delivered and received, changed where it reads until something of it arrives: while drafted by
 * whoever may draft, once approved only by whoever may approve, and only by one who acts where it is delivered.
 */
function DeliveredTo(props: { order: Order; orders: Orders; onRead: (orders: Orders) => Promise<void> }) {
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
      <ChoiceRow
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
          await props.onRead(answer.body);
          return null;
        }}
      />
    </div>
  );
}

const titleOf = (orders: Orders, order: Order): string => {
  const supplier = orders.suppliers.find((each) => each.id === order.supplier_id)?.name ?? order.supplier_id;
  return `${copy.number(order.number)} · ${supplier}`;
};

/** The order's own heading, by its id. */
const HEADING = "order-panel";

export function OrderPanel({
  id,
  orders,
  order,
  onChanged,
  onRead,
}: {
  id: string;
  orders: Orders;
  order: Order;
  /** Each done once the panel shows the order as it now stands. */
  onChanged: (orders: Orders, said: string) => Promise<void>;
  onRead: (orders: Orders) => Promise<void>;
}) {
  const [printing, setPrinting] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  // A step taken goes with its button: the keyboard goes on to the order's own heading.
  const changed = async (next: Orders, said: string) => {
    await onChanged(next, said);
    goOnFrom(() => document.getElementById(HEADING));
  };
  const answered = (answer: Answer, said: string) => {
    if (answer.ok) {
      setFailure(null);
      void changed(answer.body, said);
    } else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <Panel id={id} opened titleId={HEADING} title={titleOf(orders, order)}>
      <Standing order={order} />
      <DeliveredTo order={order} orders={orders} onRead={onRead} />
      <LinesTable orders={orders} order={order} />
      <Note>{totalWords(order.total - order.gst, order.gst, order.currency)}</Note>
      <Steps
        order={order}
        onAnswer={answered}
        receive={
          <ReceiveButtons
            order={order}
            reached={actsAt(orders, order)}
            onAnswer={answered}
            onReceive={() => {
              setReceiving(true);
            }}
          />
        }
      >
        <Button
          icon={ACTION_ICONS.printer}
          variant="outline"
          size="small"
          onClick={() => {
            setPrinting(true);
          }}
        >
          {copy.order.print}
        </Button>
      </Steps>
      <Receiving
        orders={orders}
        order={order}
        receiving={receiving}
        onChanged={(next, said) => void changed(next, said)}
        onRead={onRead}
        onDone={() => {
          setReceiving(false);
        }}
      />
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={[]} />
      {printing && (
        <OrderSheet
          orders={orders}
          order={order}
          onPrinted={() => {
            setPrinting(false);
          }}
        />
      )}
    </Panel>
  );
}
