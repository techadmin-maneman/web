// The drawer that counts in a transfer on its way (docs/decisions/0158-transfers-in-transit.md), in full or short, with a
// word on what was lost. A hair system's pieces that arrived are scanned, and those not scanned went missing on the way
// (docs/decisions/0162-scanning-labels.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { classes } from "@maneman/ui/classes";
import { Field, Fieldset, NumberInput, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { FormRefusal } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { pluralOf } from "@maneman/web-kit/figures";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Stock } from "../api.ts";
import { stock as words } from "../content/stock.ts";
import { stockTransit as copy } from "../content/stock-transit.ts";
import { notWhole } from "../lib/whole.ts";
import { skuOf } from "./holdings.ts";
import { PieceScans } from "./PieceScans.tsx";
import { stockApi } from "./stock-api.ts";
import { placeName } from "./StockForm.tsx";

type Transfer = Stock["in_transit"][number];

interface ReceivingProps {
  readonly stock: Stock;
  readonly transfer: Transfer;
  readonly onDone: (stock: Stock | null) => void;
}

const receiptOf = (received: number, units: readonly string[], note: string) => ({
  received,
  ...(units.length === 0 ? {} : { units: [...units] }),
  ...(note === "" ? {} : { note }),
});

/** Records what arrived of one transfer, once, and what it was refused for. */
function useReceipt({ stock, transfer, onDone }: ReceivingProps) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const record = (receipt: ReturnType<typeof receiptOf>) =>
    once(async () => {
      setFailure(null);
      const answer = await stockApi.receiveTransfer(transfer.id, receipt);
      // Received but not read again: the page reads for itself after any write.
      if (answer.ok) onDone(answer.body ?? stock);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return { failure, busy, record };
}

/** What arrived of one transfer, and a word on it, before it is recorded. */
function Receiving(props: ReceivingProps) {
  const { stock, transfer, onDone } = props;
  const item = skuOf(stock, transfer.consumable_code);
  // Whole SKUs sent are counted in as SKUs; a part of one, in its unit.
  const each = transfer.quantity % item.sku_size === 0 ? item.sku_size : 1;
  const [typed, setArrived] = useState(String(transfer.quantity / each));
  const [units, setUnits] = useState<readonly string[]>([]);
  const [note, setNote] = useState("");
  const { failure, busy, record } = useReceipt(props);
  const consumable = stock.consumables.find((each) => each.code === transfer.consumable_code);
  const arrived = units.length > 0 ? String(units.length) : typed;
  const figure = Number(arrived) * each;
  const over = figure > transfer.quantity;
  const ready = /^\d{1,6}$/.test(arrived.trim()) && !over;
  const refused = (box: string) => boxError(copy.errors, failure, box);
  return (
    <>
      <Fieldset className={form.fields} legend={copy.receive} legendLook="hidden" disabled={busy}>
        {consumable?.hair_system === true && <PieceScans units={units} onUnits={setUnits} amongFields />}
        <Field
          label={words.record.inUnit(copy.arrived, pluralOf(each === item.sku_size ? item.sku : item.unit))}
          className={form.field}
          error={refused("received") ?? notWhole(arrived) ?? (over ? copy.errors.received : undefined)}
        >
          {(control) => (
            <NumberInput
              {...control}
              width="figure"
              type="text"
              inputMode="numeric"
              maxLength={6}
              readOnly={units.length > 0}
              value={arrived}
              onChange={(event) => {
                setArrived(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={copy.note} className={classes(form.field, form.wide)} error={refused("note")}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={200}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          )}
        </Field>
      </Fieldset>
      {ready && figure < transfer.quantity && <Note>{copy.short(words.held(transfer.quantity - figure, item))}</Note>}
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="small"
          busy={busy}
          disabled={!ready}
          onClick={() => void record(receiptOf(figure, units, note.trim()))}
        >
          {copy.confirm}
        </Button>
        <CancelButton
          onClick={() => {
            onDone(null);
          }}
        />
      </FormActions>
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={["received", "note"]} />
    </>
  );
}

const nameOf = (stock: Stock, transfer: Transfer): string =>
  stock.consumables.find((each) => each.code === transfer.consumable_code)?.name ?? transfer.consumable_code;

export function ReceivingDrawer({ stock, transfer, onDone }: ReceivingProps) {
  return (
    <FormDrawer
      title={copy.receiveLabel(nameOf(stock, transfer), placeName(stock, transfer.to))}
      sub={copy.sentFrom(placeName(stock, transfer.from))}
      onClose={() => {
        onDone(null);
      }}
    >
      <Receiving stock={stock} transfer={transfer} onDone={onDone} />
    </FormDrawer>
  );
}
