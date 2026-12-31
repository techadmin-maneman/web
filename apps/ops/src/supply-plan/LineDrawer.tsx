// One line of the supply plan opened to decide (docs/decisions/0180-supply-plan.md): what it rests on, then approved at
// the quantity left in its box, once asked, or rejected with why, a step of its drawer. Someone who may only look, or a
// line decided since, has the figures alone.

import { VERBS } from "@maneman/brand/action-icons";
import { skusOf } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Field, TextInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import { NoValue } from "@maneman/ui/NoValue";
import { Fact } from "@maneman/ui/DescriptionList";
import { useMissing } from "@maneman/ui/useMissing";
import { WholeWords } from "@maneman/ui/WholeWords";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { supplyPlan as copy } from "../content/supply-plan.ts";
import { useAccess } from "../lib/access.ts";
import { useAsk, whyRefused } from "../lib/ask.ts";
import { AskWhy } from "../lib/AskWhy.tsx";
import { heardOfAct } from "../lib/may-be-in.ts";
import { notWhole } from "../lib/whole.ts";
import { decidedCount, outcomeOf } from "./Decided.tsx";
import { costOf, holdsOf, needOf, priceOf, whereOf, type Line, type Plan } from "./plan-line.ts";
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

/** The line approved at the count in its box, once asked; or on to rejecting it. */
function Approve(props: { readonly line: Line; readonly onDecided: OnDecided; readonly onReject: () => void }) {
  const { line } = props;
  const [typed, setTyped] = useState(String(line.proposed));
  const { asking, ask, close } = useAsk();
  const count = Number(typed);
  const sound = Number.isInteger(count) && count >= 1;
  const missing = useMissing({ count: sound ? null : "" });
  const price = priceOf(line);
  return (
    <form noValidate onSubmit={missing.press(ask)}>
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
      <ActionBar
        cancel={
          <Button icon={VERBS.decline} variant="secondary" onClick={props.onReject}>
            {copy.reject}
          </Button>
        }
      >
        <Button type="submit" variant="primary">
          {copy.approve}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="supply-plan.approve"
          title={copy.askApprove(line.name)}
          yes={copy.approve}
          body={dotted(
            skusOf(count, line),
            copy.line[line.kind === "transfer" ? "to" : "from"](whereOf(line)),
            costOf(line, count),
          )}
          onYes={() =>
            whyRefused(copy.errors, supplyPlanApi.approveLine(line.id, count).then(heardOfAct), ({ body }) => {
              props.onDecided(body, copy.approvedSaid[line.kind]);
            })
          }
          onNo={close}
        />
      )}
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
  const mayDecide = useAccess().mayCall("POST /api/supply-plan/lines/{id}/approve") && line.state === "proposed";
  const where = whereOf(line);
  return (
    <Drawer
      title={keptWhole(line.name)}
      sub={line.kind === "transfer" ? copy.line.to(where) : copy.line.from(where)}
      onClose={props.onClose}
    >
      <Figures line={line} />
      {mayDecide && (
        <Approve
          line={line}
          onDecided={onDecided}
          onReject={() => {
            setRejecting(true);
          }}
        />
      )}
      {mayDecide && rejecting && (
        <AskWhy
          step
          title={copy.askReject(line.name)}
          yes={copy.confirmReject}
          label={copy.why_label}
          onYes={(why) =>
            whyRefused(copy.errors, supplyPlanApi.rejectLine(line.id, why).then(heardOfAct), ({ body }) => {
              onDecided(body, copy.rejectedSaid);
            })
          }
          onNo={() => {
            setRejecting(false);
          }}
        />
      )}
    </Drawer>
  );
}
