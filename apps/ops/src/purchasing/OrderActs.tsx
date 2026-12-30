// An order approved or marked sent, from its panel (./OrderPanel.tsx): each button asks first, naming the order, whose
// it is and how much it comes to.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Note } from "@maneman/ui/Note";
import { inCurrency } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { useAccess } from "../lib/access.ts";
import { totalWords } from "./order-words.ts";
import { purchasingApi } from "./purchasing-api.ts";
import type { Order } from "./types.ts";

type Act = "approve" | "send";
type Answer = Awaited<ReturnType<typeof purchasingApi.sendOrder>>;

interface Props {
  readonly order: Order;
  readonly supplier: string;
  /** Once the API has taken it, with what to say of it. */
  readonly onAnswer: (answer: Answer, said: string) => void;
}

function AskOrder({
  asking,
  order,
  supplier,
  onAnswer,
  onClose,
}: Props & { readonly asking: Act; readonly onClose: () => void }) {
  const number = copy.number(order.number);
  const answered = (answer: Answer, said: string) => {
    if (!answer.ok) return errorText(copy.errors, answer);
    onAnswer(answer, said);
    return null;
  };
  const covers = (
    <>
      <Note>{supplier}</Note>
      <Note>{totalWords(order.total - order.gst, order.gst, order.currency)}</Note>
    </>
  );
  if (asking === "send") {
    return (
      <ConfirmSheet
        act="order.send"
        title={copy.order.askSend(number)}
        yes={copy.order.sendNumber(number)}
        onYes={async () => answered(await purchasingApi.sendOrder(order.id), copy.order.sent)}
        onNo={onClose}
      >
        {covers}
      </ConfirmSheet>
    );
  }
  return (
    <ConfirmSheet
      act="order.approve"
      title={copy.order.askApprove(number)}
      yes={copy.order.approveTotal(inCurrency(order.total, order.currency))}
      onYes={async () => answered(await purchasingApi.approveOrder(order.id), copy.order.approved)}
      onNo={onClose}
    >
      {covers}
    </ConfirmSheet>
  );
}

/** The one of the two the order can take now, and its question; nothing where it can take neither. */
export function OrderActs({ approvable, ...props }: Props & { readonly approvable: boolean }) {
  const { order } = props;
  const maySend = useAccess().mayCall("POST /api/purchase-orders/{id}/send");
  const [asking, setAsking] = useState<Act | null>(null);
  if (!approvable && !(order.state === "approved" && maySend)) return null;
  const can: Act = approvable ? "approve" : "send";
  const approveWords = order.approved_by === null ? copy.order.approve : copy.order.secondApprove;
  return (
    <>
      <Button
        key={can}
        variant="primary"
        size="small"
        onClick={() => {
          setAsking(can);
        }}
      >
        {can === "approve" ? approveWords : copy.order.send}
      </Button>
      {/* Gone with its button, once the order has moved on. */}
      {asking === can && (
        <AskOrder
          {...props}
          asking={asking}
          onAnswer={(answer, said) => {
            setAsking(null);
            props.onAnswer(answer, said);
          }}
          onClose={() => {
            setAsking(null);
          }}
        />
      )}
    </>
  );
}
