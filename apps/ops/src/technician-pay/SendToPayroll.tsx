// Send to payroll on Money › Technician pay (./PayStatement.tsx): the page's button, and the question it opens.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Note } from "@maneman/ui/Note";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { sumOf } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useState } from "react";
import type { components } from "../api-schema.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { technicianPayApi } from "./technician-pay-api.ts";

const copy = technicianPay.statement;

type Statement = components["schemas"]["PayStatement"];

/** Whom a month's lines pay and how much: "3 technicians · Rs. 1,24,800". */
const coveredBy = (lines: Statement["lines"]): string =>
  copy.payroll.covers(
    copy.totalOf(new Set(lines.map((line) => line.technician_id)).size),
    rupees(sumOf(lines, (line) => line.amount ?? 0)),
  );

interface SendProps {
  readonly month: string;
  /** The month as the question read it, for the page to show too. */
  readonly onRead: (statement: Statement) => void;
  /** The API has taken the send, `whole` where payroll confirmed everybody. */
  readonly onSent: (whole: boolean) => void;
}

/**
 * Asked before the month is sent: who it pays and how much, read as it opens, as the month may have moved since the
 * page was; it cannot be sent until those are in. A refusal is said here, the question left open: so are the people
 * payroll has not confirmed, who are sent again from it over the same figures until newer ones come.
 */
function SendQuestion({ month, onRead, onSent, onClose }: SendProps & { readonly onClose: () => void }) {
  const load = useCallback(async () => {
    const answer = await technicianPayApi.payStatement(month);
    if (answer.ok) onRead(answer.body);
    return answer;
  }, [month, onRead]);
  const [statement, retry, , reread] = useLoad(load);
  const send = async () => {
    const answer = await technicianPayApi.sendToPayroll(month);
    if (!answer.ok) return answer.status === 503 ? copy.payroll.off : errorText(technicianPay.errors, answer);
    const { refused } = answer.body;
    onSent(refused === 0);
    if (refused === 0) {
      onClose();
      return null;
    }
    void reread();
    return copy.payroll.refused(refused);
  };
  return (
    <ConfirmSheet
      act="pay.send"
      title={copy.payroll.ask(copy.monthName(month))}
      yes={copy.payroll.sendMonth(copy.monthName(month))}
      ready={statement.state === "loaded"}
      onYes={send}
      onNo={onClose}
    >
      {statement.state === "loading" && <PanelLoading shape="line" />}
      {statement.state === "failed" && <PanelFailed onRetry={retry} requestId={statement.requestId} />}
      {statement.state === "loaded" && <Note>{coveredBy(statement.value.lines)}</Note>}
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
