// One line of the supply plan opened to decide (docs/decisions/0180-supply-plan.md): what it rests on, then approved at
// the quantity left in its box, or rejected with why. Someone who may only look, or a line decided since, has the
// figures alone.

import { VERBS } from "@maneman/brand/action-icons";
import { skusOf } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { Failure } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Fact } from "@maneman/ui/DescriptionList";
import { Refused } from "@maneman/ui/Refusal";
import { useAskFocus } from "@maneman/ui/useAskFocus";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useState, type RefObject } from "react";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { notWhole } from "../lib/whole.ts";
import { decidedCount, outcomeOf } from "./Decided.tsx";
import { costOf, holdsOf, needOf, priceOf, whereOf, type Answer, type Line, type Plan } from "./plan-line.ts";
import { supplyPlanApi } from "./supply-plan-api.ts";

type OnDecided = (plan: Plan, said: string) => void;

/** What the line rests on. What an order holds leaves out the cities' own stock, so only a transfer says its shortfall. */
function Figures({ line }: { readonly line: Line }) {
  const { columns, line: words } = copy;
  return (
    <div className={form.record}>
      {line.kind === "transfer" ? (
        <Fact term={columns.from} details={line.from ?? <NoValue />} />
      ) : (
        <Fact term={words.city} details={line.city ?? copy.everyCity} />
      )}
      <Fact term={columns.visits} details={needOf(line.need, line)} />
      <Fact term={columns.hand} details={needOf(line.safety, line)} />
      <Fact term={columns.holds} details={holdsOf(line)} />
      {line.kind === "transfer" && (
        <Fact term={words.short} details={needOf(Math.max(line.need + line.safety - line.usable, 0), line)} />
      )}
      <Fact term={words.proposed} details={skusOf(line.proposed, line)} />
      {line.state === "approved" && <Fact term={columns.quantity} details={decidedCount(line)} />}
      {line.state !== "proposed" && <Fact term={words.status} details={<WholeWords text={outcomeOf(line)} />} />}
    </div>
  );
}

/** Sends one decision at a time, and says what was refused above its buttons. */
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
  const missing = useMissing({ why: why === "" ? "" : null });
  return (
    <form
      noValidate
      onSubmit={missing.press(() => {
        send(() => supplyPlanApi.rejectLine(props.line.id, why), copy.rejectedSaid);
      })}
    >
      <div className={form.fields}>
        <Field label={copy.why_label} className={form.wide} error={missing.at("why")}>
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
      <Refused errors={copy.errors} failed={failure} />
      <ActionBar cancel={<CancelButton disabled={busy} onClick={props.onKeep} />}>
        <Button type="submit" variant="secondary" words busy={busy}>
          {copy.confirmReject}
        </Button>
      </ActionBar>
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
  const missing = useMissing({ count: sound ? null : "" });
  const price = priceOf(line);
  return (
    <form
      noValidate
      onSubmit={missing.press(() => {
        send(() => supplyPlanApi.approveLine(line.id, count), copy.approvedSaid[line.kind]);
      })}
    >
      <div className={form.fields}>
        <Field
          label={copy.quantity(line.name, line.sku)}
          error={notWhole(typed) ?? missing.at("count")}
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
      <Refused errors={copy.errors} failed={failure} />
      <ActionBar
        cancel={
          <Button
            ref={props.rejectButton}
            icon={VERBS.decline}
            variant="secondary"
            disabled={busy}
            onClick={props.onReject}
          >
            {copy.reject}
          </Button>
        }
      >
        <Button type="submit" variant="primary" busy={busy}>
          {copy.approve}
        </Button>
      </ActionBar>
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
    <Drawer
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
    </Drawer>
  );
}
