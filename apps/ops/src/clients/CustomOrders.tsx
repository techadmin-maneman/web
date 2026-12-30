// The client's custom orders, beneath the stock their profile matches (docs/decisions/0174-custom-orders.md): each
// with its spec, price and where it stands, its payment link sent again, a payment made outside Razorpay recorded or
// the order cancelled while unpaid, and refunded once paid; and a new one raised, free for a client whose first fit is
// paid (docs/decisions/0427-free-and-hand-recorded-custom-orders.md).

import { VERBS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { DISMISS } from "@maneman/ui/words";
import { Panel } from "@maneman/ui/Panel";
import { TextLink, textLinkLook } from "@maneman/ui/TextLink";
import { rowPath } from "@maneman/ui/target";
import { OpsLink } from "../frame/Shell.tsx";
import { Button, RowButton } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, columnWidth, type ColumnWidth, FIGURE, RowActions, RowHead, Table } from "@maneman/ui/Table";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { focusIfLost } from "@maneman/ui/arrival";
import { useCallback, useEffect, useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { customOrders as copy } from "../content/custom-orders.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { RaiseCustomOrder, type CustomOrders } from "./RaiseCustomOrder.tsx";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { ActionBar } from "@maneman/ui/ActionBar";
import { clientsApi } from "./clients-api.ts";
import { type Answer, type Order, paidByHand, RecordPayment, REFUND_REASONS } from "./CustomOrderByHand.tsx";
import { HandRefundForm } from "./CustomOrderHandRefund.tsx";

const TITLE_ID = "custom-orders";

/**
 * A paid order refunded in full, for the reason chosen, which the API checks holds: in a drawer from its row. One paid
 * through its link goes back through Razorpay; one paid by hand is paid back from the bank and recorded. A free order
 * has nothing to refund.
 */
function Refund(props: { order: Order; supplier: string; onAnswer: (answer: Answer, said: string) => void }) {
  const { order, onAnswer } = props;
  const access = useAccess();
  const [open, setOpen] = useState(false);
  if ((order.status !== "paid" && order.status !== "ordered") || order.paid_by === "free") return null;
  const byHand = paidByHand(order);
  if (!access.mayCall(byHand ? "POST /api/custom-orders/{id}/refund-by-hand" : "POST /api/custom-orders/{id}/refund"))
    return null;
  const number = copy.number(order.number);
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <RowButton
        icon={VERBS.refund}
        aria-label={copy.refundLabel(number)}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.refundOpen}
      </RowButton>
      {open && (
        <Drawer title={copy.refundLabel(number)} onClose={close}>
          {byHand ? (
            <HandRefundForm
              order={order}
              supplier={props.supplier}
              onDone={(answer) => {
                close();
                onAnswer(answer, copy.handRefund.recorded);
              }}
              onCancel={close}
            />
          ) : (
            <RefundForm
              order={order}
              onAnswer={(answer, said) => {
                // Refused, the drawer stays open and says why; refunded, it closes on the order's new state.
                if (!answer.ok) return;
                close();
                onAnswer(answer, said);
              }}
              onCancel={close}
            />
          )}
        </Drawer>
      )}
    </>
  );
}

/** Why the order is refunded, and the refund itself, one press. */
function RefundForm(props: { order: Order; onAnswer: (answer: Answer, said: string) => void; onCancel: () => void }) {
  const { order, onAnswer } = props;
  const [reason, setReason] = useState<(typeof REFUND_REASONS)[number]>(
    order.status === "paid" ? "not_ordered" : "late",
  );
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const refund = () =>
    once(async () => {
      setRefused(null);
      const answer = await clientsApi.refundCustomOrder(order.id, reason);
      setRefused(answer.ok ? null : errorText(copy.errors, { code: answer.code, fields: answer.fields }));
      onAnswer(answer, copy.refunded);
    });
  return (
    <div className={form.fields}>
      <Field label={copy.refundWhy} className={form.field}>
        {(control) => (
          <Select
            {...control}
            value={reason}
            disabled={busy}
            onChange={(event) => {
              setReason(REFUND_REASONS.find((each) => each === event.target.value) ?? "late");
            }}
          >
            {REFUND_REASONS.map((each) => (
              <option key={each} value={each}>
                {copy.reasons[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {refused !== null && <Refusal className={form.error} said={refused} />}
      <ActionBar cancel={<CancelButton onClick={props.onCancel} />}>
        <Button variant="destructive" busy={busy} onClick={() => void refund()}>
          {copy.refund}
        </Button>
      </ActionBar>
    </div>
  );
}

/** Sends the payment link again, for one the client was never sent. */
function SendLink({ order, onAnswer }: { order: Order; onAnswer: (answer: Answer, said: string) => void }) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const send = () =>
    once(async () => {
      setFailure(null);
      const answer = await clientsApi.sendCustomOrderLink(order.id);
      if (!answer.ok) setFailure({ code: answer.code, fields: answer.fields });
      // Answered, and still never sent: Razorpay would not make the link.
      else if (answer.body.orders.some((each) => each.id === order.id && each.link_sent_at === null))
        setFailure({ code: "unknown" });
      else onAnswer(answer, copy.sent);
    });
  return (
    <>
      <RowButton icon={VERBS.send} busy={busy} onClick={() => void send()}>
        {copy.sendAgain}
      </RowButton>
      {failure !== null && (
        <RefusedPress
          row={copy.number(order.number)}
          said={errorText(copy.errors, failure)}
          again={() => void send()}
        />
      )}
    </>
  );
}

/** Whether the order is free and nothing of it ordered yet: its purchase order still a draft, so it may be cancelled. */
const freeUnsent = (order: Order) => order.paid_by === "free" && order.may_cancel;

function Steps(props: { order: Order; supplier: string; onAnswer: (answer: Answer, said: string) => void }) {
  const { order, onAnswer } = props;
  const access = useAccess();
  const mayCancel = access.mayCall("POST /api/custom-orders/{id}/cancel");
  if (freeUnsent(order))
    return (
      mayCancel && (
        <RowActions>
          <Cancel order={order} onAnswer={onAnswer} />
        </RowActions>
      )
    );
  if (order.status !== "awaiting_payment") return <Refund {...props} />;
  return (
    <RowActions>
      {order.link_sent_at === null && access.mayCall("POST /api/custom-orders/{id}/send-link") && (
        <SendLink order={order} onAnswer={onAnswer} />
      )}
      {access.mayCall("POST /api/custom-orders/{id}/payment") && <RecordPayment {...props} />}
      {mayCancel && <Cancel order={order} onAnswer={onAnswer} />}
    </RowActions>
  );
}

/**
 * Cancel, asked once more: an unpaid order's payment link stops working, and a free order's draft purchase order is
 * cancelled with it.
 */
function Cancel({ order, onAnswer }: { order: Order; onAnswer: (answer: Answer, said: string) => void }) {
  const [asking, setAsking] = useState(false);
  const cancel = async () => {
    const answer = await clientsApi.cancelCustomOrder(order.id);
    if (!answer.ok) return errorText(copy.errors, { code: answer.code, fields: answer.fields });
    setAsking(false);
    onAnswer(answer, copy.cancelled);
    return null;
  };
  return (
    <>
      <RowButton
        icon={VERBS.cancelOrder}
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.cancelOrder}
      </RowButton>
      {asking && (
        <ConfirmSheet
          act="custom-order.cancel"
          title={freeUnsent(order) ? copy.cancelFreeAsk : copy.cancelAsk}
          yes={copy.cancelYes}
          sending={copy.cancelling}
          no={DISMISS.keep}
          tone="danger"
          onYes={cancel}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

/** Where the order stands: a paid one by how it was paid, and one paid by hand refunded by the bank. */
function statusOf(order: Order): string {
  if (order.status === "paid") return copy.paidThus[order.paid_by ?? ""] ?? copy.statuses.paid;
  if (order.status === "refunded" && paidByHand(order)) return copy.refundedByBank;
  return copy.statuses[order.status];
}

/** The orders' columns by what each holds: the order's number, what it is made to, its price and its state. */
const WIDTHS: readonly (ColumnWidth | undefined)[] = ["short", undefined, "amount", "state"];

/** One order's row. */
function OrderRow(props: { order: Order; supplier: string; onAnswer: (answer: Answer, said: string) => void }) {
  const { order, onAnswer } = props;
  return (
    <>
      <tr>
        <RowHead>{copy.number(order.number)}</RowHead>
        <td>{copy.spec(order)}</td>
        <td className={FIGURE}>{order.paid_by === "free" ? copy.free : rupees(order.amount)}</td>
        <td>
          {/* One run of words, so a card keeps the point and what follows it together. */}
          <span>
            {statusOf(order)}
            {order.status === "awaiting_payment" && order.short_url !== null && (
              <>
                {" · "}
                <TextLink href={order.short_url} newTab>
                  {copy.link}
                </TextLink>
              </>
            )}
            {(order.status === "paid" || order.status === "ordered") &&
              order.po_id !== null &&
              order.po_number !== null && (
                <>
                  {" · "}
                  <OpsLink
                    className={textLinkLook({ compact: true })}
                    to={rowPath("/purchasing", "order", order.po_id)}
                  >
                    {copy.purchaseOrder(order.po_number)}
                  </OpsLink>
                </>
              )}
            {order.status === "arrived" && order.piece_at !== null && ` · ${copy.pieceAt(order.piece_at)}`}
          </span>
        </td>
        <td className={ACTIONS}>
          <Steps order={order} supplier={props.supplier} onAnswer={onAnswer} />
        </td>
      </tr>
    </>
  );
}

function OrdersTable({
  customOrders,
  onAnswer,
}: {
  customOrders: CustomOrders;
  onAnswer: (answer: Answer, said: string) => void;
}) {
  if (customOrders.orders.length === 0) return <EmptyState look="panel" line={copy.none} />;
  return (
    <Table controls>
      <thead>
        <tr>
          {copy.columns.map((column, at) => (
            <th key={column} scope="col" className={columnWidth(WIDTHS[at])}>
              {column}
            </th>
          ))}
          <th scope="col" className={columnWidth("fit")}>
            <VisuallyHidden>{copy.actions}</VisuallyHidden>
          </th>
        </tr>
      </thead>
      <tbody>
        {customOrders.orders.map((order) => (
          <OrderRow
            key={order.id}
            order={order}
            supplier={customOrders.suppliers.find((each) => each.id === order.supplier_id)?.name ?? copy.theSupplier}
            onAnswer={onAnswer}
          />
        ))}
      </tbody>
    </Table>
  );
}

export function CustomOrders({ clientId }: { clientId: string }) {
  const load = useCallback(() => clientsApi.customOrders(clientId), [clientId]);
  const [loaded, retry, setCustomOrders] = useLoad(load);
  const [raising, setRaising] = useState(false);
  const [said, say] = useSaid();
  const access = useAccess();
  const current = loaded.state === "loaded" ? loaded.value : null;
  // A change takes the button that made it with it, as Cancel the order or Send the link: the focus lands on the
  // panel's heading rather than on nothing.
  useEffect(() => {
    if (said !== null) focusIfLost(document.getElementById(TITLE_ID));
  }, [said]);
  const changed = (next: CustomOrders, words: string) => {
    setCustomOrders(next);
    say(words);
  };
  const answered = (answer: Answer, words: string) => {
    if (answer.ok) changed(answer.body, words);
  };
  return (
    <Panel titleId={TITLE_ID} title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && <OrdersTable customOrders={current} onAnswer={answered} />}
      {current !== null && raising && (
        <Drawer
          title={copy.raise.title}
          onClose={() => {
            setRaising(false);
          }}
        >
          <RaiseCustomOrder
            clientId={clientId}
            customOrders={current}
            onRaised={(next, words) => {
              changed(next, words);
              setRaising(false);
            }}
            onReread={setCustomOrders}
            onClose={() => {
              setRaising(false);
            }}
          />
        </Drawer>
      )}
      {current !== null && !current.profile_ready && access.mayCall("POST /api/clients/{id}/custom-orders") && (
        <Note>{copy.errors.profile}</Note>
      )}
      {current !== null &&
        current.profile_ready &&
        !raising &&
        access.mayCall("POST /api/clients/{id}/custom-orders") && (
          <div className={form.actions}>
            <Button
              icon={VERBS.add}
              variant="secondary"
              onClick={() => {
                setRaising(true);
              }}
            >
              {copy.raise.open}
            </Button>
          </div>
        )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
