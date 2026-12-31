// Send to payroll on Money › Technician pay (./PayStatement.tsx): the page's button, and the question it opens.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Note } from "@maneman/ui/Note";
import { Failed, PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { states } from "@maneman/ui/words";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import type { components } from "../api-schema.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { technicianPayApi, type PayrollToSend } from "./technician-pay-api.ts";

const copy = technicianPay.statement;

type Statement = components["schemas"]["PayStatement"];

/** What could not be read, so is not sent, a line each. */
const unreadWords = ({ unread, expenses_unread }: Pick<PayrollToSend, "unread" | "expenses_unread">): string[] => [
  ...(unread > 0 ? [copy.payroll.unread(unread)] : []),
  ...(expenses_unread ? [copy.payroll.expensesUnread] : []),
];

/** Whom the month pays and how much, what of it the month's table does not show, and who is left out. */
function Covers({ pay, onRetry }: { readonly pay: PayrollToSend; readonly onRetry: () => void }) {
  const some = (paise: number) => (paise === 0 ? null : rupees(paise));
  const includes = copy.payroll.includes(some(pay.holiday_pay), some(pay.expenses));
  const notRead = unreadWords(pay);
  return (
    <>
      <Note>{copy.payroll.covers(pay.people, rupees(pay.total))}</Note>
      {includes !== null && <Note>{includes}</Note>}
      {pay.without_rate.length > 0 && <Note>{copy.payroll.withoutRate(pay.without_rate)}</Note>}
      {pay.not_in_frappe.length > 0 && <Note>{copy.payroll.notInFrappe(pay.not_in_frappe)}</Note>}
      {notRead.length > 0 && <Failed message={notRead.join(" ")} retry={states.retry} onRetry={onRetry} />}
    </>
  );
}

interface SendProps {
  readonly month: string;
  /** The month as the question read it, for the page to show too. */
  readonly onRead: (statement: Statement) => void;
  /** The API has taken the send, `whole` where payroll refused nobody. */
  readonly onSent: (whole: boolean) => void;
}

/** The month as a send would find it, and the page's own read beside it; null where payroll is not connected. */
async function readToSend(month: string, onRead: SendProps["onRead"]) {
  const [answer, statement] = await Promise.all([
    technicianPayApi.payrollToSend(month),
    technicianPayApi.payStatement(month),
  ]);
  if (statement.ok) onRead(statement.body);
  return !answer.ok && answer.code === "hr_off" ? { ok: true as const, body: null } : answer;
}

/** What the last send left undone: why, and what it could not read, over the figures it was sent on. */
interface Undone {
  readonly why: string | null;
  readonly unread: readonly string[];
  readonly over: PayrollToSend | null;
}

/** Its words. What it could not read is the figures' own to say once they are read again, where it has a why besides. */
const undoneWords = ({ why, unread, over }: Undone, pay: PayrollToSend | null): string =>
  [...(why === null ? [] : [why]), ...(why !== null && pay !== over ? [] : unread)].join(" ");

/**
 * Asked before the month is sent: who it pays and how much, by the send's own rules, read as it opens; it cannot be
 * sent until those are in. What it shows goes with the send. Where the month has moved since, the send is refused and
 * the figures are read again from loading. A refusal is said here, the question left open, until the next press or Try
 * again: so are the people payroll refused, who are sent again from it over the same figures until newer ones come.
 */
function SendQuestion({ month, onRead, onSent, onClose }: SendProps & { readonly onClose: () => void }) {
  const [asked, retry, , reread] = useLoad(useCallback(() => readToSend(month, onRead), [month, onRead]));
  const pay = asked.state === "loaded" ? asked.value : null;
  const [undone, setUndone] = useState<Undone | null>(null);
  const tryAgain = () => {
    setUndone(null);
    retry();
  };
  const send = async () => {
    if (pay === null) return;
    setUndone(null);
    const answer = await technicianPayApi.sendToPayroll(month, pay);
    if (!answer.ok) {
      if (answer.code === "pay_changed" || answer.code === "pay_unread") retry();
      const { errors } = technicianPay;
      const why = answer.running === true ? errors.in_progress : errorText(errors, answer);
      setUndone({ why, unread: [], over: pay });
      return;
    }
    const refused = answer.body.refused_only;
    const unread = unreadWords(answer.body);
    const isWhole = refused === 0 && unread.length === 0;
    onSent(isWhole);
    if (isWhole) {
      onClose();
      return;
    }
    setUndone({ why: refused === 0 ? null : copy.payroll.refused(refused), unread, over: pay });
    void reread();
  };
  return (
    <ConfirmSheet
      act="pay.send"
      title={copy.payroll.ask(copy.monthName(month))}
      yes={copy.payroll.sendMonth(copy.monthName(month))}
      ready={pay !== null}
      refused={undone === null ? null : undoneWords(undone, pay)}
      onYes={send}
      onNo={onClose}
    >
      {asked.state === "loading" && <PanelLoading shape="line" />}
      {asked.state === "failed" && <PanelFailed onRetry={tryAgain} requestId={asked.requestId} />}
      {asked.state === "loaded" && pay === null && <Note>{technicianPay.errors.hr_off}</Note>}
      {pay !== null && <Covers pay={pay} onRetry={tryAgain} />}
    </ConfirmSheet>
  );
}

/** Send to payroll for the month: the page's button, and the question it opens. */
export function SendToPayroll(props: SendProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="primary"
        size="control"
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.payroll.send}
      </Button>
      {open && (
        <SendQuestion
          {...props}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
