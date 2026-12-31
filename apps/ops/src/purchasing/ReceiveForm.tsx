// What arrived of an order at the warehouse (docs/decisions/0167-receipts-and-landed-cost.md): for each line how many
// SKUs were accepted, damaged or failed their check, its lot and expiry; and the receipt's supplier invoice, rupee rate
// for an order in another currency, and its freight, duty and clearing, which the landed cost shares out.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { Button } from "@maneman/ui/Button";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Checkbox, ChoiceGroup, Field, Fieldset, TextInput } from "@maneman/ui/Field";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { microRupeesFromRupees, paiseFromRupees } from "@maneman/web-kit/money";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useAsksFirst } from "@maneman/ui/leave-first";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { purchasing as copy } from "../content/purchasing.ts";
import { notWhole } from "../lib/whole.ts";
import form from "@maneman/ui/forms.module.css";
import { hasMovedOn } from "./OrderActs.tsx";
import { lineName } from "./order-words.ts";
import type { Order, Orders } from "./types.ts";
import styles from "./purchasing.module.css";
import { Refused } from "@maneman/ui/Refusal";
import { ActionBar } from "@maneman/ui/ActionBar";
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

/** A check ops make, as the order list names it. */
type Check = Orders["receipt_checks"][number];

/** Whether a line's failed pieces name what they failed: a hair system's do, while ops make any check. */
const namesPoints = (draft: LineDraft, hairSystem: boolean, checks: readonly Check[]) =>
  hairSystem && checks.length > 0 && Number(draft.failed) > 0;

/** What a line's failed pieces are ticked as failing, of the checks ops still make. */
const ticked = (draft: LineDraft, checks: readonly Check[]) =>
  draft.points.filter((point) => checks.some((check) => check.id === point));

const WHOLE = /^\d{1,7}$/;
const RUPEES = /^\d{1,9}(?:\.\d{1,2})?$/;

function ReceiptEntry(props: {
  label: string;
  value: string;
  /** A day, and not words. */
  day?: boolean;
  maxLength?: number | undefined;
  disabled?: boolean;
  onChange: (text: string) => void;
  error: string | null;
}) {
  if (props.day === true) {
    return (
      <Field label={props.label} className={form.field} error={props.error}>
        {(control) => <DatePicker {...control} ahead label={props.label} value={props.value} onDay={props.onChange} />}
      </Field>
    );
  }
  return (
    <Field label={props.label} className={form.field} error={props.error}>
      {(control) => (
        <TextInput
          {...control}
          width="figure"
          maxLength={props.maxLength}
          value={props.value}
          disabled={props.disabled}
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
/** Every box the form draws, each line's by its place in the list: lines.2.lot_code. */
const boxesOf = (order: Order, checks: readonly Check[]): string[] => [
  ...order.lines.flatMap((line, index) =>
    Object.values(LINE_BOXES)
      .filter((box) => box !== LINE_BOXES.points || (line.hair_system && checks.length > 0))
      .map((box) => `lines.${String(index)}.${box}`),
  ),
  ...Object.values(EXTRA_BOXES).filter((box) => box !== EXTRA_BOXES.rate || order.currency !== "INR"),
];

/** Words for the box the API refused, if it is this one. */
type BoxRefused = (box: string) => string | null;

/** The checks a hair system's failed pieces failed, each ticked: those ops make, in their order. */
function FailedPoints(props: {
  checks: readonly Check[];
  draft: LineDraft;
  onDraft: (draft: LineDraft) => void;
  error: string | null;
}) {
  const { draft, onDraft } = props;
  return (
    <ChoiceGroup legend={copy.receive.failedPoints} ruled error={props.error}>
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
  hairSystem: boolean;
  /** The checks ops make of a hair system. */
  checks: readonly Check[];
  onDraft: (draft: LineDraft) => void;
  refused: BoxRefused;
  /** Whether a press found something still to fill: each box left empty is marked. */
  pressed: boolean;
  busy: boolean;
}) {
  const { draft, onDraft, refused, pressed } = props;
  const figure = (box: string, typed: string) =>
    refused(box) ?? notWhole(typed) ?? (pressed && !WHOLE.test(typed.trim()) ? "" : null);
  const unticked = pressed && ticked(draft, props.checks).length === 0;
  const set = (field: keyof LineDraft) => (text: string) => {
    onDraft({ ...draft, [field]: text });
  };
  return (
    <Fieldset legend={keptWhole(props.name)} disabled={props.busy}>
      <div className={form.fields}>
        <ReceiptEntry
          label={copy.receive.received(props.sku)}
          value={draft.received}
          onChange={set("received")}
          error={figure(LINE_BOXES.received, draft.received)}
        />
        <ReceiptEntry
          label={copy.receive.damaged}
          value={draft.damaged}
          onChange={set("damaged")}
          error={figure(LINE_BOXES.damaged, draft.damaged)}
        />
        <ReceiptEntry
          label={copy.receive.failed}
          value={draft.failed}
          onChange={set("failed")}
          error={figure(LINE_BOXES.failed, draft.failed)}
        />
        {namesPoints(draft, props.hairSystem, props.checks) && (
          <FailedPoints
            checks={props.checks}
            draft={draft}
            onDraft={onDraft}
            error={refused(LINE_BOXES.points) ?? (unticked ? "" : null)}
          />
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
          day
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

/** The most characters of a supplier's invoice the API keeps. */
const INVOICE_MAX = 60;

function ExtrasFields({
  order,
  extras,
  onExtras,
  refused,
  pressed,
  busy,
}: {
  order: Order;
  extras: Extras;
  onExtras: (extras: Extras) => void;
  refused: BoxRefused;
  /** Whether a press found something still to fill. */
  pressed: boolean;
  busy: boolean;
}) {
  const entry = (field: keyof Extras, label: string) => (
    <ReceiptEntry
      label={label}
      value={extras[field]}
      maxLength={field === "invoice" ? INVOICE_MAX : undefined}
      disabled={busy}
      onChange={(text) => {
        onExtras({ ...extras, [field]: text });
      }}
      error={
        refused(EXTRA_BOXES[field]) ??
        (pressed && field !== "invoice" && !RUPEES.test(extras[field].trim()) ? "" : null)
      }
    />
  );
  return (
    <div className={form.fields}>
      {entry("invoice", copy.receive.invoice)}
      {order.currency !== "INR" && entry("rate", copy.receive.rate(order.currency))}
      {entry("freight", copy.receive.freight)}
      {entry("duty", copy.receive.duty)}
      {entry("clearing", copy.receive.clearing)}
    </div>
  );
}

/** The receipt as the API takes it, from what was typed, and the checks ops make of a hair system. */
function receiptBody(order: Order, lines: readonly LineDraft[], extras: Extras, checks: readonly Check[]) {
  return {
    lines: order.lines.map((line, index) => {
      const draft = lines[index];
      return {
        po_line_id: line.id,
        received: Number(draft?.received ?? 0),
        damaged: Number(draft?.damaged ?? 0),
        qc_failed: Number(draft?.failed ?? 0),
        ...(draft !== undefined && namesPoints(draft, line.hair_system, checks)
          ? { qc_failed_points: ticked(draft, checks) }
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

/** Whether the receipt names a check ops no longer make. */
const namesOneGone = (body: ReturnType<typeof receiptBody>, checks: readonly Check[]): boolean =>
  body.lines.some((line) => line.qc_failed_points?.some((point) => !checks.some((check) => check.id === point)));

const ERRORS = copy.receive.errors;

/** Whether everything typed can be sent: each figure one, and each failed piece saying what it failed. */
const canSend = (order: Order, lines: readonly LineDraft[], extras: Extras, checks: readonly Check[]): boolean =>
  lines.every((line) => [line.received, line.damaged, line.failed].every((figure) => WHOLE.test(figure.trim()))) &&
  lines.every(
    (line, index) =>
      !namesPoints(line, order.lines[index]?.hair_system ?? false, checks) || ticked(line, checks).length > 0,
  ) &&
  [extras.freight, extras.duty, extras.clearing].every((amount) => RUPEES.test(amount.trim())) &&
  (order.currency === "INR" || RUPEES.test(extras.rate.trim()));

interface ReceiveProps {
  readonly orders: Orders;
  readonly order: Order;
  readonly onReceived: (orders: Orders, said: string) => void;
  /** The order can no longer be received, and why: the step is over. */
  readonly onMovedOn: (why: string) => Promise<void>;
  /** Reads the order again, which the drawer then shows; null where no answer came. What is typed stays. */
  readonly readAgain: () => Promise<{ readonly orders: Orders } | null>;
}

/**
 * Sends the receipt, and what it was refused for. The form asks for what failed as the page last read the checks, so a
 * receipt refused for it finds them changed since: they are read again, and the form drawn with them. `sendsAs` says
 * whether what is typed can be sent with the checks as they now are.
 */
function useReceipt(props: ReceiveProps) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const send = (body: ReturnType<typeof receiptBody>, sendsAs: (checks: readonly Check[]) => boolean) =>
    once(async () => {
      setFailure(null);
      const answer = await purchasingApi.receive(props.order.id, body);
      if (answer.ok) {
        props.onReceived(answer.body, copy.receive.done);
        return;
      }
      const refused = { code: answer.code, fields: answer.fields };
      if (hasMovedOn(answer.code)) {
        await props.onMovedOn(errorText(ERRORS, refused));
        return;
      }
      if (boxError(ERRORS, refused, LINE_BOXES.points) === null) {
        setFailure(refused);
        return;
      }
      const latest = await props.readAgain();
      if (latest === null) {
        setFailure(refused);
        return;
      }
      const checks = latest.orders.receipt_checks;
      setFailure(namesOneGone(body, checks) && sendsAs(checks) ? { code: "checks_changed" } : refused);
    });
  /** What a box was refused for is given: its words go, and any other box's stay. */
  const given = (box: string) => {
    if (failure === null || boxError(ERRORS, failure, box) === null) return;
    const fields = failure.fields?.filter((each) => each !== box) ?? [];
    setFailure(fields.length === 0 ? null : { ...failure, fields });
  };
  return { failure, busy, send, given };
}

export function ReceiveForm(props: ReceiveProps) {
  const { orders, order } = props;
  const checks = orders.receipt_checks;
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
  const { failure, busy, send, given } = useReceipt(props);
  const first = useAsksFirst("changing", busy, false);
  const sendsAs = (made: readonly Check[]) => canSend(order, lines, extras, made);
  const missing = useMissing({ receipt: sendsAs(checks) ? null : "" });
  const pressed = missing.at("receipt") !== null;
  return (
    <div className={form.group} role="group" aria-label={copy.receive.title} {...first.listens}>
      <DrawerChanged value={first.changed}>
        <div className={styles.lines}>
          {order.lines.map((line, index) => (
            <div key={line.id} className={styles.line}>
              <LineFields
                name={lineName(orders, line)}
                sku={orders.consumables.find((each) => each.code === line.consumable_code)?.sku ?? ""}
                draft={lines[index] ?? EMPTY_LINE}
                hairSystem={line.hair_system}
                checks={checks}
                onDraft={(draft) => {
                  if (draft.points !== lines[index]?.points) given(`lines.${String(index)}.${LINE_BOXES.points}`);
                  setLines(lines.map((each, at) => (at === index ? draft : each)));
                }}
                refused={(box) => boxError(ERRORS, failure, `lines.${String(index)}.${box}`)}
                pressed={pressed}
                busy={busy}
              />
            </div>
          ))}
          <div className={styles.line}>
            <ExtrasFields
              order={order}
              extras={extras}
              onExtras={setExtras}
              refused={(box) => boxError(ERRORS, failure, box)}
              pressed={pressed}
              busy={busy}
            />
          </div>
        </div>
      </DrawerChanged>
      <Refused errors={ERRORS} failed={failure} boxes={boxesOf(order, checks)} />
      <ActionBar>
        <Button
          variant="primary"
          busy={busy}
          busyLabel={copy.receive.sending}
          onClick={missing.press(() => send(receiptBody(order, lines, extras, checks), sendsAs))}
        >
          {copy.receive.send}
        </Button>
      </ActionBar>
      {first.question}
    </div>
  );
}
