// The client's custom orders, beneath the stock their profile matches (docs/decisions/0174-custom-orders.md): each
// with its spec, price and where it stands, its payment link sent again, a payment made outside Razorpay recorded or
// the order cancelled while unpaid, and refunded once paid; and a new one raised, free for a client whose first fit is
// paid (docs/decisions/0427-free-and-hand-recorded-custom-orders.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Panel } from "@maneman/ui/Panel";
import { TextLink, textLinkLook } from "@maneman/ui/TextLink";
import { rowPath } from "@maneman/ui/target";
import { OpsLink } from "../frame/Shell.tsx";
import { Button, RowButton } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Field, Select } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, columnWidth, type ColumnWidth, FIGURE, RowActions, Table } from "@maneman/ui/Table";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { rupees } from "@maneman/web-kit/money";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { focusIfLost } from "@maneman/ui/arrival";
import { useCallback, useEffect, useState } from "react";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { customOrders as copy } from "../content/custom-orders.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { PanelLoading, PanelFailed } from "@maneman/ui/States";
import { RaiseCustomOrder, type CustomOrders } from "./RaiseCustomOrder.tsx";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { FormActions } from "@maneman/ui/FormActions";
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
        icon={ACTION_ICONS.banknoteArrowDown}
        aria-label={copy.refundLabel(number)}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.refundOpen}
      </RowButton>
      {open && (
        <FormDrawer title={copy.refundLabel(number)} onClose={close}>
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
        </FormDrawer>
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
      const answer = await clientsApi.refundCustomOrder(order.id, reason);
      setRefused(answer.ok ? null : errorText(copy.errors, { code: answer.code, fields: answer.fields }));
      onAnswer(answer, copy.refunded);
    });
  return (
    <div className={form.fields}>
      {refused !== null && <Refusal className={form.error} said={refused} />}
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
      <FormActions>
        <Button
          icon={ACTION_ICONS.banknoteArrowDown}
          variant="destructive"
          size="small"
          busy={busy}
          onClick={() => void refund()}
        >
          {copy.refund}
        </Button>
        <CancelButton onClick={props.onCancel} />
      </FormActions>
    </div>
  );
}

/** Whether the order is free and nothing of it ordered yet: its purchase order still a draft, so it may be cancelled. */
const freeUnsent = (order: Order) => order.paid_by === "free" && order.may_cancel;

function Steps(props: {
  order: Order;
  supplier: string;
  onAnswer: (answer: Answer, said: string) => void;
  cancel: Cancel;
}) {
  const { order, onAnswer, cancel } = props;
  const access = useAccess();
  const mayCancel = access.mayCall("POST /api/custom-orders/{id}/cancel") && !cancel.asking;
  if (freeUnsent(order))
    return (
      mayCancel && (
        <RowActions>
          <CancelOpen cancel={cancel} />
        </RowActions>
      )
    );
  if (order.status !== "awaiting_payment") return <Refund {...props} />;
  return (
    <RowActions>
      {order.link_sent_at === null && access.mayCall("POST /api/custom-orders/{id}/send-link") && (
        <RowButton
          icon={ACTION_ICONS.send}
          onClick={() =>
            void clientsApi.sendCustomOrderLink(order.id).then((answer) => {
              onAnswer(answer, copy.sent);
            })
          }
        >
          {copy.sendAgain}
        </RowButton>
      )}
      {access.mayCall("POST /api/custom-orders/{id}/payment") && <RecordPayment {...props} />}
      {mayCancel && <CancelOpen cancel={cancel} />}
    </RowActions>
  );
}

/** The row's cancel: asked, the button gives way to its question on a line of its own beneath the row. */
interface Cancel {
  readonly asking: boolean;
  readonly ask: () => void;
  readonly opener: ReturnType<typeof useAskFocus<HTMLButtonElement>>["opener"];
}

function CancelOpen({ cancel }: { cancel: Cancel }) {
  return (
    <RowButton icon={ACTION_ICONS.fileX} ref={cancel.opener} onClick={cancel.ask}>
      {copy.cancelOrder}
    </RowButton>
  );
}

/**
 * Cancel, asked once more: an unpaid order's payment link stops working, and a free order's draft purchase order is
 * cancelled with it. The ask opens on Keep, and Keep goes back.
 */
function CancelAsk(props: {
  order: Order;
  onAnswer: (answer: Answer, said: string) => void;
  focus: ReturnType<typeof useAskFocus<HTMLButtonElement>>;
  onKeep: () => void;
}) {
  const { order, onAnswer, focus } = props;
  // One cancelling per intent: a second press inside the first's round trip asks nothing.
  const [busy, once] = useOneAtATime();
  const ask = freeUnsent(order) ? copy.cancelFreeAsk : copy.cancelAsk;
  return (
    <div ref={focus.question} role="group" aria-label={ask}>
      <p className={typeLook("secondary", classes(strong, form.fieldLabel))}>{ask}</p>
      <FormActions>
        <Button
          icon={ACTION_ICONS.fileX}
          variant="destructive"
          size="small"
          busy={busy}
          busyLabel={copy.cancelling}
          onClick={() =>
            void once(async () => {
              onAnswer(await clientsApi.cancelCustomOrder(order.id), copy.cancelled);
            })
          }
        >
          {copy.cancelYes}
        </Button>
        <CancelButton ref={focus.safe} keep disabled={busy} onClick={props.onKeep} />
      </FormActions>
    </div>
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

/** One order's row; its cancel asked on a line of its own beneath it, as wide as the table. */
function OrderRow(props: { order: Order; supplier: string; onAnswer: (answer: Answer, said: string) => void }) {
  const { order, onAnswer } = props;
  const [asking, setAsking] = useState(false);
  const focus = useAskFocus(asking);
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
          <Steps
            order={order}
            supplier={props.supplier}
            onAnswer={onAnswer}
            cancel={{
              asking,
              ask: () => {
                setAsking(true);
              },
              opener: focus.opener,
            }}
          />
        </td>
      </tr>
      {asking && (order.status === "awaiting_payment" || freeUnsent(order)) && (
        <tr>
          <td colSpan={WIDTHS.length + 1}>
            <CancelAsk
              order={order}
              onAnswer={(answer, said) => {
                // Answered, or refused as the order moved on, the ask is over; any other refusal may be tried again.
                if (answer.ok || answer.code === "order_state") setAsking(false);
                onAnswer(answer, said);
              }}
              focus={focus}
              onKeep={() => {
                setAsking(false);
              }}
            />
          </td>
        </tr>
      )}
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
  const [failure, setFailure] = useState<Failure | null>(null);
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
    setFailure(null);
    setRaising(false);
  };
  const answered = (answer: Answer, words: string) => {
    if (answer.ok) changed(answer.body, words);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <Panel titleId={TITLE_ID} title={copy.title}>
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={retry} requestId={loaded.requestId} />}
      {current !== null && <OrdersTable customOrders={current} onAnswer={answered} />}
      {current !== null && raising && (
        <FormDrawer
          title={copy.raise.title}
          onClose={() => {
            setRaising(false);
          }}
        >
          <RaiseCustomOrder
            clientId={clientId}
            customOrders={current}
            onRaised={changed}
            onReread={setCustomOrders}
            onClose={() => {
              setRaising(false);
            }}
          />
        </FormDrawer>
      )}
      {current !== null && !current.profile_ready && access.mayCall("POST /api/clients/{id}/custom-orders") && (
        <Note>{copy.errors.profile}</Note>
      )}
      {current !== null &&
        current.profile_ready &&
        !raising &&
        access.mayCall("POST /api/clients/{id}/custom-orders") && (
          <FormActions>
            <Button
              icon={ACTION_ICONS.plus}
              variant="secondary"
              size="small"
              onClick={() => {
                setRaising(true);
              }}
            >
              {copy.raise.open}
            </Button>
          </FormActions>
        )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </Panel>
  );
}
