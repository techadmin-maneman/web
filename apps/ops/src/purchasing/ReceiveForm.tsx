// What arrived of an order at the warehouse (docs/decisions/0167-receipts-and-landed-cost.md): for each line how many
// SKUs were accepted, damaged or failed their check, its lot and expiry; and the receipt's supplier invoice, rupee rate
// for an order in another currency, and its freight, duty and clearing, which the landed cost shares out.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Checkbox, ChoiceGroup, Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { microRupeesFromRupees, paiseFromRupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { notWhole } from "../lib/whole.ts";
import form from "@maneman/ui/forms.module.css";
import { lineName } from "./order-words.ts";
import type { Order, Orders } from "./types.ts";
import styles from "./purchasing.module.css";
import { FormRefusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { purchasingApi } from "./purchasing-api.ts";

interface LineDraft {
  readonly received: string;
  readonly damaged: string;
  readonly failed: string;
  /** What a hair system's failed pieces failed, of the checks ops make, by their IDs. */
  readonly points: readonly string[];
  readonly lot: string;
  readonly expires: string;
}

const EMPTY_LINE: LineDraft = { received: "0", damaged: "0", failed: "0", points: [], lot: "", expires: "" };

/** Whether a hair system's line has failed pieces, which name what they failed. */
const namesPoints = (draft: LineDraft, hairSystem: boolean) => hairSystem && Number(draft.failed) > 0;

const WHOLE = /^\d{1,7}$/;
const RUPEES = /^\d{1,9}(?:\.\d{1,2})?$/;

function ReceiptEntry(props: {
  label: string;
  value: string;
  type?: string;
  onChange: (text: string) => void;
  error: string | null;
}) {
  return (
    <Field label={props.label} className={form.field} error={props.error}>
      {(control) => (
        <TextInput
          {...control}
          width={props.type === "date" ? undefined : "figure"}
          type={props.type ?? "text"}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** A line's boxes, and an extra's, by the names the API refuses them by. */
const LINE_BOXES = {
  received: "received",
  damaged: "damaged",
  failed: "qc_failed",
  points: "qc_failed_points",
  lot: "lot_code",
  expires: "expires_on",
};
const EXTRA_BOXES = {
  invoice: "supplier_invoice",
  rate: "rate_micro_rupees",
  freight: "freight_paise",
  duty: "duty_paise",
  clearing: "clearing_paise",
};
/** Every box the form draws, each line's by its place in the list: lines.2.lot_code. `checking` as in receiptBody. */
const boxesOf = (order: Order, checking: boolean): string[] => [
  ...order.lines.flatMap((line, index) =>
    Object.values(LINE_BOXES)
      .filter((box) => box !== LINE_BOXES.points || (line.hair_system && checking))
      .map((box) => `lines.${String(index)}.${box}`),
  ),
  ...Object.values(EXTRA_BOXES).filter((box) => box !== EXTRA_BOXES.rate || order.currency !== "INR"),
];

/** Words for the box the API refused, if it is this one. */
type Refused = (box: string) => string | null;

/** A check ops make, as the order list names it. */
type Check = Orders["receipt_checks"][number];

/** The checks a hair system's failed pieces failed, each ticked: those ops make, in their order. */
function FailedPoints(props: {
  checks: readonly Check[];
  draft: LineDraft;
  onDraft: (draft: LineDraft) => void;
  error: string | null;
}) {
  const { draft, onDraft } = props;
  return (
    <ChoiceGroup
      legend={copy.receive.failedPoints}
      ruled
      hint={draft.points.length === 0 ? copy.receive.tickOne : undefined}
      error={props.error}
    >
      {props.checks.map((point) => (
        <Checkbox
          key={point.id}
          label={point.name}
          checked={draft.points.includes(point.id)}
          onChange={(event) => {
            const points = event.target.checked
              ? [...draft.points, point.id]
              : draft.points.filter((each) => each !== point.id);
            onDraft({ ...draft, points });
          }}
        />
      ))}
    </ChoiceGroup>
  );
}

function LineFields(props: {
  name: string;
  sku: string;
  draft: LineDraft;
  /** The checks ops make, for a hair system's line; null for any other. */
  checks: readonly Check[] | null;
  onDraft: (draft: LineDraft) => void;
  refused: Refused;
}) {
  const { draft, onDraft, refused } = props;
  const set = (field: keyof LineDraft) => (text: string) => {
    onDraft({ ...draft, [field]: text });
  };
  return (
    <Fieldset legend={keptWhole(props.name)}>
      <div className={form.fields}>
        <ReceiptEntry
          label={copy.receive.received(props.sku)}
          value={draft.received}
          onChange={set("received")}
          error={refused(LINE_BOXES.received) ?? notWhole(draft.received)}
        />
        <ReceiptEntry
          label={copy.receive.damaged}
          value={draft.damaged}
          onChange={set("damaged")}
          error={refused(LINE_BOXES.damaged) ?? notWhole(draft.damaged)}
        />
        <ReceiptEntry
          label={copy.receive.failed}
          value={draft.failed}
          onChange={set("failed")}
          error={refused(LINE_BOXES.failed) ?? notWhole(draft.failed)}
        />
        {props.checks !== null && namesPoints(draft, true) && (
          <FailedPoints checks={props.checks} draft={draft} onDraft={onDraft} error={refused(LINE_BOXES.points)} />
        )}
        <ReceiptEntry
          label={copy.receive.lot}
          value={draft.lot}
          onChange={set("lot")}
          error={refused(LINE_BOXES.lot)}
        />
        <ReceiptEntry
          label={copy.receive.expires}
          value={draft.expires}
          type="date"
          onChange={set("expires")}
          error={refused(LINE_BOXES.expires)}
        />
      </div>
    </Fieldset>
  );
}

/** The receipt's own figures, as typed: its invoice, rupee rate, freight, duty and clearing. */
interface Extras {
  readonly invoice: string;
  readonly rate: string;
  readonly freight: string;
  readonly duty: string;
  readonly clearing: string;
}

function ExtrasFields({
  order,
  extras,
  onExtras,
  refused,
}: {
  order: Order;
  extras: Extras;
  onExtras: (extras: Extras) => void;
  refused: Refused;
}) {
  const extra = (field: keyof Extras) => (text: string) => {
    onExtras({ ...extras, [field]: text });
  };
  return (
    <div className={form.fields}>
      <ReceiptEntry
        label={copy.receive.invoice}
        value={extras.invoice}
        onChange={extra("invoice")}
        error={refused(EXTRA_BOXES.invoice)}
      />
      {order.currency !== "INR" && (
        <ReceiptEntry
          label={copy.receive.rate(order.currency)}
          value={extras.rate}
          onChange={extra("rate")}
          error={refused(EXTRA_BOXES.rate)}
        />
      )}
      <ReceiptEntry
        label={copy.receive.freight}
        value={extras.freight}
        onChange={extra("freight")}
        error={refused(EXTRA_BOXES.freight)}
      />
      <ReceiptEntry
        label={copy.receive.duty}
        value={extras.duty}
        onChange={extra("duty")}
        error={refused(EXTRA_BOXES.duty)}
      />
      <ReceiptEntry
        label={copy.receive.clearing}
        value={extras.clearing}
        onChange={extra("clearing")}
        error={refused(EXTRA_BOXES.clearing)}
      />
    </div>
  );
}

/** The receipt as the API takes it, from what was typed; `checking` while ops check any point of a hair system. */
function receiptBody(order: Order, lines: readonly LineDraft[], extras: Extras, checking: boolean) {
  return {
    lines: order.lines.map((line, index) => {
      const draft = lines[index];
      return {
        po_line_id: line.id,
        received: Number(draft?.received ?? 0),
        damaged: Number(draft?.damaged ?? 0),
        qc_failed: Number(draft?.failed ?? 0),
        ...(draft !== undefined && namesPoints(draft, line.hair_system && checking)
          ? { qc_failed_points: [...draft.points] }
          : {}),
        lot_code: draft === undefined || draft.lot.trim() === "" ? null : draft.lot.trim(),
        expires_on: draft === undefined || draft.expires === "" ? null : draft.expires,
      };
    }),
    supplier_invoice: extras.invoice.trim() === "" ? null : extras.invoice.trim(),
    rate_micro_rupees: order.currency === "INR" ? null : microRupeesFromRupees(extras.rate),
    freight_paise: paiseFromRupees(extras.freight),
    duty_paise: paiseFromRupees(extras.duty),
    clearing_paise: paiseFromRupees(extras.clearing),
    note: null,
  };
}

export function ReceiveForm(props: {
  orders: Orders;
  order: Order;
  onReceived: (orders: Orders, said: string) => void;
  onCancel: () => void;
}) {
  const { orders, order } = props;
  const [lines, setLines] = useState<readonly LineDraft[]>(() =>
    order.lines.map((line) => ({
      received: String(Math.max(0, line.quantity - line.received)),
      damaged: "0",
      failed: "0",
      points: [],
      lot: "",
      expires: "",
    })),
  );
  const [extras, setExtras] = useState<Extras>({ invoice: "", rate: "", freight: "0", duty: "0", clearing: "0" });
  const [failure, setFailure] = useState<Failure | null>(null);
  const foreign = order.currency !== "INR";
  // A hair system's failed pieces name what they failed while ops check any point.
  const checking = orders.receipt_checks.length > 0;
  const ready =
    lines.every((line) => [line.received, line.damaged, line.failed].every((figure) => WHOLE.test(figure.trim()))) &&
    lines.every(
      (line, index) =>
        !namesPoints(line, (order.lines[index]?.hair_system ?? false) && checking) || line.points.length > 0,
    ) &&
    [extras.freight, extras.duty, extras.clearing].every((amount) => RUPEES.test(amount.trim())) &&
    (!foreign || RUPEES.test(extras.rate.trim()));
  const send = async () => {
    const body = receiptBody(order, lines, extras, checking);
    const answer = await purchasingApi.receive(order.id, body);
    if (answer.ok) props.onReceived(answer.body, copy.receive.done);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <div className={form.group} role="group" aria-label={copy.receive.title}>
      <div className={styles.lines}>
        {order.lines.map((line, index) => (
          <div key={line.id} className={styles.line}>
            <LineFields
              name={lineName(orders, line)}
              sku={orders.consumables.find((each) => each.code === line.consumable_code)?.sku ?? ""}
              draft={lines[index] ?? EMPTY_LINE}
              checks={line.hair_system && checking ? orders.receipt_checks : null}
              onDraft={(draft) => {
                setLines(lines.map((each, at) => (at === index ? draft : each)));
              }}
              refused={(box) => boxError(copy.errors, failure, `lines.${String(index)}.${box}`)}
            />
          </div>
        ))}
        <div className={styles.line}>
          <ExtrasFields
            order={order}
            extras={extras}
            onExtras={setExtras}
            refused={(box) => boxError(copy.errors, failure, box)}
          />
        </div>
      </div>
      <FormActions>
        <Button
          icon={ACTION_ICONS.packageCheck}
          variant="primary"
          size="small"
          disabled={!ready}
          onClick={() => void send()}
        >
          {copy.receive.send}
        </Button>
        <CancelButton onClick={props.onCancel} />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={boxesOf(order, checking)} />
    </div>
  );
}
