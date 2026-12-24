// Send to payroll on Money › Technician pay (./PayStatement.tsx): the page's button, and the question it opens.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Note } from "@maneman/ui/Note";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { sumOf } from "@maneman/web-kit/figures";
import { rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useCallback, useRef, useState } from "react";
import type { components } from "../api-schema.ts";
import { technicianPay } from "../content/technician-pay.ts";
import { AskFirst } from "../lib/AskFirst.tsx";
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
  /** The API has taken the send, `whole` where payroll refused nobody. */
  readonly onSent: (whole: boolean) => void;
}

/**
 * Asked before the month is sent: who it pays and how much, read as it opens, as the month may have moved since the
 * page was; it cannot be sent until those are in. A refusal is said here, the question left open: so are the people
 * payroll refused, who are sent again from it over the same figures until newer ones come.
 */
function SendQuestion({ month, onRead, onSent, onClose }: SendProps & { readonly onClose: () => void }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const [sending, once] = useOneAtATime();
  const load = useCallback(async () => {
    const answer = await technicianPayApi.payStatement(month);
    if (answer.ok) onRead(answer.body);
    return answer;
  }, [month, onRead]);
  const [statement, retry, , reread] = useLoad(load);
  const send = () =>
    once(async () => {
      setRefusal(null);
      const answer = await technicianPayApi.sendToPayroll(month);
      if (!answer.ok) {
        setRefusal(answer.status === 503 ? copy.payroll.off : errorText(technicianPay.errors, answer));
        return;
      }
      const { refused } = answer.body;
      onSent(refused === 0);
      if (refused === 0) {
        onClose();
        return;
      }
      setRefusal(copy.payroll.refused(refused));
      void reread();
    });
  return (
    <AskFirst
      title={copy.payroll.ask(copy.monthName(month))}
      act={copy.payroll.sendMonth(copy.monthName(month))}
      busy={sending}
      waits={statement.state !== "loaded"}
      refusal={refusal}
      onAct={() => void send()}
      onClose={onClose}
    >
      {statement.state === "loading" && <PanelLoading />}
      {statement.state === "failed" && <PanelFailed onRetry={retry} requestId={statement.requestId} />}
      {statement.state === "loaded" && <Note>{coveredBy(statement.value.lines)}</Note>}
    </AskFirst>
  );
}

/** Send to payroll for the month: the page's button, and the question it opens. */
export function SendToPayroll(props: SendProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <>
      <Button
        icon={ACTION_ICONS.send}
        variant="primary"
        size="control"
        ref={button}
        onClick={() => {
          setOpen(true);
        }}
      >
        {copy.payroll.send}
      </Button>
      {open && <SendQuestion {...props} onClose={close} />}
    </>
  );
}
