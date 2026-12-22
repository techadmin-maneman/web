// One line of the supply plan opened to decide (docs/decisions/0180-supply-plan.md): what it rests on, then approved at
// the quantity left in its box, or rejected with why. Someone who may only look, or a line decided since, has the
// figures alone.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { skusOf } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Failure } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { NoValue } from "@maneman/ui/NoValue";
import { ReadRow } from "@maneman/ui/RecordRows";
import { FormRefusal } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useState, type RefObject } from "react";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { notWhole } from "../lib/whole.ts";
import { outcomeOf } from "./Decided.tsx";
import { costOf, holdsOf, needOf, priceOf, whereOf, type Answer, type Line, type Plan } from "./plan-line.ts";
import { supplyPlanApi } from "./supply-plan-api.ts";

type OnDecided = (plan: Plan, said: string) => void;

/** What the line rests on. What an order holds leaves out the cities' own stock, so only a transfer says its shortfall. */
function Figures({ line }: { readonly line: Line }) {
  const { columns, line: words } = copy;
  return (
    <div className={form.record}>
      {line.kind === "transfer" ? (
        <ReadRow label={columns.from} value={line.from ?? <NoValue />} />
      ) : (
        <ReadRow label={words.city} value={line.city ?? copy.everyCity} />
      )}
      <ReadRow label={columns.visits} value={needOf(line.need, line)} />
      <ReadRow label={columns.hand} value={needOf(line.safety, line)} />
      <ReadRow label={columns.holds} value={holdsOf(line)} />
      {line.kind === "transfer" && (
        <ReadRow label={words.short} value={needOf(Math.max(line.need + line.safety - line.usable, 0), line)} />
      )}
      <ReadRow label={words.proposed} value={skusOf(line.proposed, line)} />
      {line.state !== "proposed" && <ReadRow label={words.status} value={<WholeWords text={outcomeOf(line)} />} />}
    </div>
  );
}

/** Sends one decision at a time, and says what was refused beneath its buttons. */
function useDecision(onDecided: OnDecided) {
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const send = (write: () => Promise<Answer>, said: string) =>
    void once(async () => {
      setFailure(null);
      const answer = await write();
      if (answer.ok) onDecided(answer.body, said);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return { busy, failure, send };
}

function Reject(props: {
  readonly line: Line;
  readonly box: RefObject<HTMLInputElement | null>;
  readonly onDecided: OnDecided;
  readonly onKeep: () => void;
}) {
  const [reason, setReason] = useState("");
  const { busy, failure, send } = useDecision(props.onDecided);
  const why = reason.trim();
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (why !== "") send(() => supplyPlanApi.rejectLine(props.line.id, why), copy.rejectedSaid);
      }}
    >
      <div className={form.fields}>
        <Field label={copy.why_label} className={form.wide}>
          {(control) => (
            <TextInput
              {...control}
              ref={props.box}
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
        <SubmitButton icon={ACTION_ICONS.circleX} variant="danger" busy={busy} disabled={why === ""}>
          {copy.confirmReject}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onKeep} />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={[]} />
    </form>
  );
}

function Approve(props: {
  readonly line: Line;
  readonly rejectButton: RefObject<HTMLButtonElement | null>;
  readonly onDecided: OnDecided;
  readonly onReject: () => void;
}) {
  const { line } = props;
  const [typed, setTyped] = useState(String(line.proposed));
  const { busy, failure, send } = useDecision(props.onDecided);
  const count = Number(typed);
  const sound = Number.isInteger(count) && count >= 1;
  const price = priceOf(line);
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (sound) send(() => supplyPlanApi.approveLine(line.id, count), copy.approvedSaid[line.kind]);
      }}
    >
      <div className={form.fields}>
        <Field
          label={copy.quantity(line.name, line.sku)}
          error={notWhole(typed)}
          hint={
            price === null
              ? undefined
              : copy.line.costs(
                  sound ? costOf(line, count) : null,
                  inCurrency(price.unit_price, price.currency),
                  line.sku,
                )
          }
        >
          {(control) => (
            <TextInput
              {...control}
              inputMode="numeric"
              width="figure"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.circleCheck} busy={busy} disabled={!sound}>
          {copy.approve}
        </SubmitButton>
        <Button
          ref={props.rejectButton}
          icon={ACTION_ICONS.circleX}
          variant="outline"
          size="small"
          disabled={busy}
          onClick={props.onReject}
        >
          {copy.reject}
        </Button>
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={[]} />
    </form>
  );
}

export function LineDrawer(props: {
  readonly line: Line;
  readonly onDecided: OnDecided;
  readonly onClose: () => void;
}) {
  const { line, onDecided } = props;
  const [rejecting, setRejecting] = useState(false);
  const { opener, safe: box } = useAskFocus<HTMLInputElement>(rejecting);
  const mayDecide = useAccess().mayCall("POST /api/supply-plan/lines/{id}/approve") && line.state === "proposed";
  const where = whereOf(line);
  return (
    <FormDrawer
      title={keptWhole(line.name)}
      sub={line.kind === "transfer" ? copy.line.to(where) : copy.line.from(where)}
      onClose={props.onClose}
    >
      <Figures line={line} />
      {mayDecide && !rejecting && (
        <Approve
          line={line}
          rejectButton={opener}
          onDecided={onDecided}
          onReject={() => {
            setRejecting(true);
          }}
        />
      )}
      {mayDecide && rejecting && (
        <Reject
          line={line}
          box={box}
          onDecided={onDecided}
          onKeep={() => {
            setRejecting(false);
          }}
        />
      )}
    </FormDrawer>
  );
}
