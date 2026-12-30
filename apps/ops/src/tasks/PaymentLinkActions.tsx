// What ops do with a "Payment owed" task on the board itself: copy the link Razorpay made, to send by hand, and have
// Razorpay text it to the client again, or make it now where it never did. A link Razorpay refused is sent from its
// dashboard, so it offers neither.

import { VERBS } from "@maneman/brand/action-icons";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { IconButton } from "@maneman/ui/IconButton";
import { Toast } from "@maneman/ui/Toast";
import { Refusal } from "@maneman/ui/Refusal";
import { useRefreshPage } from "@maneman/ui/refresh";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type Task } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { askLink } from "../content/common.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk } from "../lib/ask.ts";
import { useSaid } from "../lib/said.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.link;

/** Answers that nothing went to the client. */
const NOT_SENT: ReadonlySet<string> = new Set(["refused", "not_texted"]);

const errorLine = (code: string): string => errorText(copy.errors, { code });

export function PaymentLinkActions({ task, subject }: { task: Task; subject: string }) {
  const [said, say] = useSaid();
  /** The address, where the browser would not copy it: shown to copy by hand. */
  const [byHand, setByHand] = useState<string | null>(null);
  const { asking, ask, close } = useAsk();
  const refresh = useRefreshPage();
  const mayResend = useAccess().mayCall("POST /api/payment-links/{id}/resend");
  const link = task.facts.group === "payment_owed" ? task.facts : null;
  // A refused link, or one closed unpaid, is sent again from Razorpay's dashboard: there is nothing here to copy or resend.
  if (link === null || link.state === "refused" || link.state === "closed") return null;
  const { url } = link;

  const copyLink = async (address: string) => {
    say(null);
    setByHand(null);
    try {
      await navigator.clipboard.writeText(address);
      say(copy.copied);
    } catch {
      setByHand(address);
    }
  };

  /** Null once it went, or once there is no more to send; else why nothing went. */
  const resend = async () => {
    say(null);
    const answer = await tasksApi.resendPaymentLink(task.id);
    if (!answer.ok) return errorLine(answer.code);
    // An outcome this build does not know yet is shown as a failure, never as done.
    const known = (copy.outcomes as Partial<Record<string, string>>)[answer.body.outcome];
    if (known === undefined) return errorLine(answer.body.outcome);
    if (NOT_SENT.has(answer.body.outcome)) return known;
    close();
    // A link that closed meanwhile is read again, so its row says so and offers nothing more to send.
    if (answer.body.outcome === "closed") refresh(known);
    else say(known);
    return null;
  };

  return (
    <>
      <span className={shared.acts}>
        {url !== null && (
          <IconButton
            size="small"
            d={VERBS.copy}
            label={`${copy.copy} · ${subject}`}
            onClick={() => void copyLink(url)}
          />
        )}
        {mayResend && <IconButton size="small" d={VERBS.send} label={`${copy.resend} · ${subject}`} onClick={ask} />}
      </span>
      {byHand !== null && (
        <span className={shared.byHand}>
          <Refusal inline said={clients.visits.book.inTheWay.notCopiedHere(byHand)} />
        </span>
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {asking && <ConfirmSheet act="link.send" {...askLink(rupees(link.amount))} onYes={resend} onNo={close} />}
    </>
  );
}
