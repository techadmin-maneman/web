// An order approved or marked sent, from its panel (./OrderPanel.tsx): each button asks first, naming the order, whose
// it is and how much it comes to.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { inCurrency } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { useAccess } from "../lib/access.ts";
import { AskFirst } from "../lib/AskFirst.tsx";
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
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const approves = asking === "approve";
  const number = copy.number(order.number);
  const act = () =>
    once(async () => {
      setRefusal(null);
      const answer = await (approves ? purchasingApi.approveOrder(order.id) : purchasingApi.sendOrder(order.id));
      if (answer.ok) onAnswer(answer, approves ? copy.order.approved : copy.order.sent);
      else setRefusal(errorText(copy.errors, answer));
    });
  return (
    <AskFirst
      title={approves ? copy.order.askApprove(number) : copy.order.askSend(number)}
      act={approves ? copy.order.approveTotal(inCurrency(order.total, order.currency)) : copy.order.sendNumber(number)}
      busy={busy}
      refusal={refusal}
      onAct={() => void act()}
      onClose={onClose}
    >
      <Note>{supplier}</Note>
      <Note>{totalWords(order.total - order.gst, order.gst, order.currency)}</Note>
    </AskFirst>
  );
}

/** The one of the two the order can take now, and its question; nothing where it can take neither. */
export function OrderActs({ approvable, ...props }: Props & { readonly approvable: boolean }) {
  const { order } = props;
  const maySend = useAccess().mayCall("POST /api/purchase-orders/{id}/send");
  const [asking, setAsking] = useState<Act | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  if (!approvable && !(order.state === "approved" && maySend)) return null;
  const can: Act = approvable ? "approve" : "send";
  const approveWords = order.approved_by === null ? copy.order.approve : copy.order.secondApprove;
  return (
    <>
      <Button
        key={can}
        icon={can === "approve" ? ACTION_ICONS.circleCheck : ACTION_ICONS.send}
        variant="primary"
        size="small"
        ref={button}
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
            requestAnimationFrame(() => button.current?.focus());
          }}
        />
      )}
    </>
  );
}
