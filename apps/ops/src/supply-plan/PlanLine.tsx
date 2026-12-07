// One line of the supply plan (docs/decisions/0180-supply-plan.md): approved at the quantity ops leave in its box, or
// rejected with why; once decided, what came of it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { Success } from "@maneman/web-kit/api";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { Field, TextInput } from "@maneman/ui/Field";
import { useState } from "react";
import { supplyPlanApi } from "./supply-plan-api.ts";
import type { paths } from "../api-schema.ts";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { notWhole } from "../lib/whole.ts";
import { FormActions } from "@maneman/ui/FormActions";

export type Plan = Success<paths["/api/supply-plan"]["get"]>;
export type Line = Plan["lines"][number];

/** What a decision answered: the whole plan, or the refusal. */
export type Answer =
  | { readonly ok: true; readonly body: Plan }
  | { readonly ok: false; readonly code: string; readonly fields: readonly string[] };

function Decided({ line, decided }: { line: Line; decided: Exclude<Line["state"], "proposed"> }) {
  const state = copy.states[decided];
  if (decided === "approved" && line.po_number !== null) return <>{copy.draftedAs(copy.order(line.po_number))}</>;
  if (decided === "rejected" && line.reject_reason !== null) return <>{`${state} · ${line.reject_reason}`}</>;
  return <>{state}</>;
}

/** Where a line stands, in its row: still to decide, or what came of it. */
export function LineState({ line }: { line: Line }) {
  if (line.state === "proposed") return <Badge tone="attention">{copy.states.proposed}</Badge>;
  return <Decided line={line} decided={line.state} />;
}

/** A line rejected, with why. */
function Reject({
  line,
  onAnswer,
  onKeep,
}: {
  line: Line;
  onAnswer: (answer: Answer, said: string) => void;
  onKeep: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <>
      <div className={form.fields}>
        <Field label={copy.why_label} className={form.wide}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="danger"
          size="small"
          disabled={reason.trim() === ""}
          onClick={() =>
            void supplyPlanApi.rejectLine(line.id, reason.trim()).then((answer) => {
              onAnswer(answer, copy.rejectedSaid);
            })
          }
        >
          {copy.confirmReject}
        </Button>
        <CancelButton onClick={onKeep} />
      </FormActions>
    </>
  );
}

export function PlanLineSteps({ line, onAnswer }: { line: Line; onAnswer: (answer: Answer, said: string) => void }) {
  const access = useAccess();
  const [quantity, setQuantity] = useState(String(line.proposed));
  const [rejecting, setRejecting] = useState(false);
  if (line.state !== "proposed") return <Decided line={line} decided={line.state} />;
  if (!access.mayCall("POST /api/supply-plan/lines/{id}/approve")) return null;
  const count = Number(quantity);
  if (rejecting) {
    return (
      <Reject
        line={line}
        onAnswer={onAnswer}
        onKeep={() => {
          setRejecting(false);
        }}
      />
    );
  }
  return (
    <>
      <div className={form.fields}>
        <Field label={copy.quantity(line.name, line.sku)} error={notWhole(quantity)}>
          {(control) => (
            <TextInput
              {...control}
              inputMode="numeric"
              value={quantity}
              onChange={(event) => {
                setQuantity(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <Button
          icon={ACTION_ICONS.circleCheck}
          variant="primary"
          size="small"
          disabled={!Number.isInteger(count) || count < 1}
          onClick={() =>
            void supplyPlanApi.approveLine(line.id, count).then((answer) => {
              onAnswer(answer, copy.approvedSaid);
            })
          }
        >
          {copy.approve}
        </Button>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="outline"
          size="small"
          onClick={() => {
            setRejecting(true);
          }}
        >
          {copy.reject}
        </Button>
      </FormActions>
    </>
  );
}
