// What ops do with a "Payment owed" task on the board itself: copy the link Razorpay made, to send by hand, and have
// Razorpay text it to the client again, or make it now where it never did. A link Razorpay refused is sent from its
// dashboard, so it offers neither.

import { VERBS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { Toast } from "@maneman/ui/Toast";
import { Refusal, RefusedPress } from "@maneman/ui/Refusal";
import { useRefreshPage } from "@maneman/ui/refresh";
import { errorText } from "@maneman/web-kit/refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { type Task } from "../api.ts";
import { clients, tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.link;

/** Answers that nothing went to the client. */
const NOT_SENT: ReadonlySet<string> = new Set(["refused", "not_texted"]);

const errorLine = (code: string): string => errorText(copy.errors, { code });

export function PaymentLinkActions({ task, subject }: { task: Task; subject: string }) {
  const [said, say] = useSaid();
  const [failed, setFailed] = useState<string | null>(null);
  /** An answer that nothing went, which another press would not change. */
  const [unsent, setUnsent] = useState<string | null>(null);
  /** The address, where the browser would not copy it: shown to copy by hand. */
  const [byHand, setByHand] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const refresh = useRefreshPage();
  const mayResend = useAccess().mayCall("POST /api/payment-links/{id}/resend");
  const link = task.facts.group === "payment_owed" ? task.facts : null;
  // A refused link, or one closed unpaid, is sent again from Razorpay's dashboard: there is nothing here to copy or resend.
  if (link === null || link.state === "refused" || link.state === "closed") return null;
  const { url } = link;

  const copyLink = async (address: string) => {
    say(null);
    setFailed(null);
    setUnsent(null);
    setByHand(null);
    try {
      await navigator.clipboard.writeText(address);
      say(copy.copied);
    } catch {
      setByHand(address);
    }
  };

  const resend = () =>
    once(async () => {
      say(null);
      setFailed(null);
      setUnsent(null);
      const answer = await tasksApi.resendPaymentLink(task.id);
      if (!answer.ok) setFailed(errorLine(answer.code));
      // A link that closed meanwhile is read again, so its row says so and offers nothing more to send.
      else if (answer.body.outcome === "closed") refresh(copy.outcomes.closed);
      else {
        // An outcome this build does not know yet is shown as a failure, never as done.
        const known = (copy.outcomes as Partial<Record<string, string>>)[answer.body.outcome];
        if (known === undefined) setFailed(errorLine(answer.body.outcome));
        else if (NOT_SENT.has(answer.body.outcome)) setUnsent(known);
        else say(known);
      }
    });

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
        {mayResend && (
          <IconButton
            size="small"
            d={VERBS.send}
            label={`${busy ? copy.sending : copy.resend} · ${subject}`}
            busy={busy}
            onClick={() => void resend()}
          />
        )}
      </span>
      {byHand !== null && (
        <span className={shared.byHand}>
          <Refusal inline said={clients.visits.book.inTheWay.notCopiedHere(byHand)} />
        </span>
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <RefusedPress row={subject} said={unsent} />
      <RefusedPress row={subject} said={failed} again={() => void resend()} />
    </>
  );
}
