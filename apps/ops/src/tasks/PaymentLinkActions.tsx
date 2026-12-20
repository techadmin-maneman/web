// What ops do with a "Payment owed" task on the board itself: copy the link Razorpay made, to send by hand, and have
// Razorpay text it to the client again, or make it now where it never did. A link Razorpay refused is sent from its
// dashboard, so it offers neither.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { Refusal } from "@maneman/ui/Refusal";
import { useRefreshPage } from "@maneman/ui/refresh";
import { LATEST } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useState } from "react";
import { type Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.link;

const errorLine = (code: string): string => errorText(copy.errors, { code });

export function PaymentLinkActions({ task, subject }: { task: Task; subject: string }) {
  const [said, say] = useSaid();
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const refresh = useRefreshPage();
  const mayResend = useAccess().mayCall("POST /api/payment-links/{id}/resend");
  const link = task.facts.group === "payment_owed" ? task.facts : null;
  // A refused link, or one closed unpaid, is sent again from Razorpay's dashboard: there is nothing here to copy or resend.
  if (link === null || link.state === "refused" || link.state === "closed") return null;
  const { url } = link;

  const copyLink = async (address: string) => {
    setFailed(null);
    try {
      await navigator.clipboard.writeText(address);
      say(copy.copied);
    } catch {
      // The browser would not copy it, so the address is shown to copy by hand.
      say(address);
    }
  };

  const resend = () =>
    once(async () => {
      say(null);
      setFailed(null);
      const answer = await tasksApi.resendPaymentLink(task.id);
      if (!answer.ok) setFailed(errorLine(answer.code));
      // A link that closed meanwhile is read again, so its row says so and offers nothing more to send.
      else if (answer.body.outcome === "closed") refresh(`${copy.outcomes.closed} ${LATEST}`);
      else {
        // An outcome this build does not know yet is shown as a failure, never as done.
        const known = (copy.outcomes as Partial<Record<string, string>>)[answer.body.outcome];
        if (known === undefined) setFailed(errorLine(answer.body.outcome));
        else say(known);
      }
    });

  return (
    <>
      <span className={shared.acts}>
        {url !== null && (
          <TextButton icon={ACTION_ICONS.copy} tone="muted" compact onClick={() => void copyLink(url)}>
            {copy.copy}
            <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
          </TextButton>
        )}
        {mayResend && (
          <TextButton icon={ACTION_ICONS.send} tone="muted" compact busy={busy} onClick={() => void resend()}>
            {busy ? copy.sending : copy.resend}
            <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
          </TextButton>
        )}
      </span>
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      {failed !== null && <Refusal inline said={failed} />}
    </>
  );
}
