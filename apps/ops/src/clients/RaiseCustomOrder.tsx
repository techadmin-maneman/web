// Raising a custom order (docs/decisions/0174-custom-orders.md): made to the client's profile, from a supplier at its
// price, with what the client pays and when the supplier promised it. Raising it sends the client the payment link; for
// a client whose first fit is paid it is free, and its purchase order is drafted at once
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md).

import type { Success } from "@maneman/web-kit/api";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useEffect, useRef, useState, type Ref } from "react";
import type { paths } from "../api-schema.ts";
import { strong, typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { customOrders as copy } from "../content/custom-orders.ts";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { indiaDate } from "@maneman/web-kit/dates";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Refused } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { plainDay } from "@maneman/web-kit/plain-date";
import { clientsApi } from "./clients-api.ts";

export type CustomOrders = Success<paths["/api/clients/{id}/custom-orders"]["get"]>;

/** What came of raising it, the answer's newest order: raised even where its link or its purchase order failed. */
function raisedSaid(raised: CustomOrders["orders"][number] | undefined): string {
  if (raised !== undefined && raised.link_sent_at !== null) return copy.raise.raised;
  if (raised !== undefined && raised.po_number !== null) return copy.raise.raisedFree;
  return copy.raise.raisedAlone;
}

/** A figure typed in a currency's main unit, in its smallest: "150.50" is 15050. */
const smallest = paiseFromRupees;

interface Draft {
  supplierId: string;
  supplierPrice: string;
  amount: string;
  promised: string;
  note: string;
}

/** The order's boxes, by the names the API refuses them by. */
const ORDER_BOXES = ["supplier_id", "supplier_price", "amount", "promised_on", "note"];

function OrderEntry(props: {
  label: string;
  value: string;
  /** A day, and not words. */
  day?: boolean;
  /** A long one, the note, which takes the form's whole row. */
  wide?: boolean;
  onChange: (text: string) => void;
  error: string | null;
  box?: Ref<HTMLInputElement>;
}) {
  if (props.day === true) {
    return (
      <Field label={props.label} className={form.field} error={props.error}>
        {(control) => <DatePicker {...control} ahead label={props.label} value={props.value} onDay={props.onChange} />}
      </Field>
    );
  }
  return (
    <Field label={props.label} className={classes(form.field, props.wide === true && form.wide)} error={props.error}>
      {(control) => (
        <TextInput
          {...control}
          ref={props.box}
          maxLength={200}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** The order's boxes, each holding what was typed or chosen. */
function OrderBoxes({
  customOrders,
  draft,
  edit,
  refused,
  priceBox,
}: {
  customOrders: CustomOrders;
  draft: Draft;
  edit: (field: keyof Draft) => (text: string) => void;
  /** What a box says: that a press found it empty, or what it was refused for. */
  refused: (box: string) => string | null;
  priceBox: Ref<HTMLInputElement>;
}) {
  const currency = customOrders.suppliers.find((each) => each.id === draft.supplierId)?.currency ?? "";
  return (
    <div className={form.fields}>
      <Field label={copy.raise.supplier} className={form.field} error={refused("supplier_id")}>
        {(control) => (
          <Select
            {...control}
            value={draft.supplierId}
            onChange={(event) => {
              edit("supplierId")(event.target.value);
            }}
          >
            {customOrders.suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <OrderEntry
        label={copy.raise.supplierPrice(currency)}
        value={draft.supplierPrice}
        onChange={edit("supplierPrice")}
        error={refused("supplier_price")}
      />
      {customOrders.first_fit_paid_at === null ? (
        <OrderEntry
          label={copy.raise.amount}
          value={draft.amount}
          onChange={edit("amount")}
          error={refused("amount")}
          box={priceBox}
        />
      ) : (
        // Free: said in the price's place, so the drawer keeps its shape for every client.
        <div className={form.field}>
          <p className={typeLook("secondary", classes(strong, form.fieldLabel))}>{copy.raise.priceLabel}</p>
          <p>{copy.raise.freeWith(plainDay(indiaDate(customOrders.first_fit_paid_at)))}</p>
        </div>
      )}
      <OrderEntry
        label={copy.raise.promised}
        day
        value={draft.promised}
        onChange={edit("promised")}
        error={refused("promised_on")}
      />
      <OrderEntry label={copy.raise.note} wide value={draft.note} onChange={edit("note")} error={refused("note")} />
    </div>
  );
}

export function RaiseCustomOrder({
  clientId,
  customOrders,
  onRaised,
  onReread,
  onClose,
}: {
  clientId: string;
  customOrders: CustomOrders;
  onRaised: (customOrders: CustomOrders, said: string) => void;
  /** The panel read again, the drawer left open. */
  onReread: (customOrders: CustomOrders) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    supplierId: customOrders.suppliers[0]?.id ?? "",
    supplierPrice: "",
    amount: "",
    promised: "",
    note: "",
  });
  const [failure, setFailure] = useState<Failure | null>(null);
  // Set once a free raise is refused and the panel read again, so the price box that comes back takes the focus.
  const [askPrice, setAskPrice] = useState(false);
  const priceBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (askPrice) priceBox.current?.focus();
  }, [askPrice, customOrders.first_fit_paid_at]);
  const edit = (field: keyof Draft) => (text: string) => {
    setDraft((before) => ({ ...before, [field]: text }));
  };
  const free = customOrders.first_fit_paid_at !== null;
  // Under Rs. 1, and Rs. 0 for a client who pays, the API refuses on the price's box.
  const missing = useMissing<string>(
    {
      supplier_id: draft.supplierId === "" ? "" : null,
      supplier_price: draft.supplierPrice.trim() === "" ? "" : null,
      amount: !free && draft.amount.trim() === "" ? "" : null,
    },
    (box) => boxError(copy.errors, failure, box),
  );
  const [busy, once] = useOneAtATime();
  const sendWords = free ? copy.raise.sendFree : copy.raise.send;
  const raise = () =>
    once(async () => {
      const answer = await clientsApi.raiseCustomOrder(clientId, {
        supplier_id: draft.supplierId,
        supplier_price: smallest(draft.supplierPrice),
        amount: free ? 0 : smallest(draft.amount),
        promised_on: draft.promised === "" ? null : draft.promised,
        note: draft.note.trim() === "" ? null : draft.note.trim(),
      });
      if (answer.ok) {
        onRaised(answer.body, raisedSaid(answer.body.orders[0]));
      } else if (free && answer.code === "invalid_request" && answer.fields.includes("amount")) {
        // Their first fit was refunded or cancelled since the panel was read: no price box to say it on, so the form
        // says it, and the panel is read again so the price box comes back.
        const reread = await clientsApi.customOrders(clientId);
        if (reread.ok) {
          setFailure({ code: "fit_unpaid" });
          setAskPrice(true);
          onReread(reread.body);
        } else {
          setFailure({ code: reread.code, fields: reread.fields });
        }
      } else {
        setFailure({ code: answer.code, fields: answer.fields });
      }
    });
  return (
    <div>
      <OrderBoxes customOrders={customOrders} draft={draft} edit={edit} refused={missing.at} priceBox={priceBox} />
      <Refused errors={copy.errors} failed={failure} boxes={ORDER_BOXES} />
      <FormActions>
        <CancelButton disabled={busy} onClick={onClose} />
        <Button variant="primary" busy={busy} busyLabel={copy.raise.raising} onClick={missing.press(raise)}>
          {sendWords}
        </Button>
      </FormActions>
    </div>
  );
}
