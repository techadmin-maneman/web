// The drawer that counts in a transfer on its way (docs/decisions/0158-transfers-in-transit.md), in full or short, with a
// word on what was lost. A hair system's pieces that arrived are scanned, and those not scanned went missing on the way
// (docs/decisions/0162-scanning-labels.md).

import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { classes } from "@maneman/ui/classes";
import { Field, Fieldset, NumberInput, TextInput } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Refused } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { pluralOf } from "@maneman/web-kit/figures";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Stock } from "../api.ts";
import { stock as words } from "../content/stock.ts";
import { stockTransit as copy } from "../content/stock-transit.ts";
import { useAsk, useUnsure } from "../lib/ask.ts";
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

/** The boxes a refusal may name. */
const BOXES = ["received", "note"];

/**
 * Records what arrived of one transfer, once, and what it was refused for: said by the question where that was asked,
 * but for one that names a box, which the box says.
 */
function useReceipt({ stock, transfer, onDone }: ReceivingProps) {
  const { asking, ask, close } = useAsk();
  const { unsure, lost, heard } = useUnsure(asking);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const send = async (receipt: ReturnType<typeof receiptOf>): Promise<Failure | null> => {
    setFailure(null);
    const answer = await heard(stockApi.receiveTransfer(transfer.id, receipt));
    // Received but not read again: the page reads for itself after any write.
    if (answer.ok) onDone(answer.body ?? stock);
    return answer.ok ? null : { code: answer.code, fields: answer.fields };
  };
  const record = (receipt: ReturnType<typeof receiptOf>) =>
    once(async () => {
      setFailure(await send(receipt));
    });
  const recordLost = async (receipt: ReturnType<typeof receiptOf>): Promise<string | null> => {
    const refused = await send(receipt);
    if (refused === null) return null;
    if (BOXES.every((box) => boxError(copy.errors, refused, box) === null)) return errorText(copy.errors, refused);
    setFailure(refused);
    close();
    return null;
  };
  return { failure: failure ?? lost, isHeld: busy || unsure, busy, record, recordLost, asking, ask, close };
}

/** How many arrived: typed, or as many as were scanned. */
function ArrivedBox(props: {
  readonly label: string;
  readonly error: string | null;
  readonly isScanned: boolean;
  readonly value: string;
  readonly onArrived: (typed: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field} error={props.error}>
      {(control) => (
        <NumberInput
          {...control}
          width="figure"
          type="text"
          inputMode="numeric"
          maxLength={6}
          readOnly={props.isScanned}
          value={props.value}
          onChange={(event) => {
            props.onArrived(event.target.value);
          }}
        />
      )}
    </Field>
  );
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
  const { failure, isHeld, busy, record, recordLost, asking, ask, close } = useReceipt(props);
  const consumable = stock.consumables.find((each) => each.code === transfer.consumable_code);
  const arrived = units.length > 0 ? String(units.length) : typed;
  const figure = Number(arrived) * each;
  const over = figure > transfer.quantity;
  const isShort = figure < transfer.quantity;
  const short = () => words.held(transfer.quantity - figure, item);
  const ready = /^\d{1,6}$/.test(arrived.trim()) && !over;
  const wrong = notWhole(arrived) ?? (over ? copy.errors.received : null);
  const receipt = () => receiptOf(figure, units, note.trim());
  const missing = useMissing({ received: ready ? null : (wrong ?? "") }, (box) => boxError(copy.errors, failure, box));
  return (
    <>
      <Fieldset className={form.fields} legend={copy.receive} legendLook="hidden" disabled={isHeld}>
        {consumable?.hair_system === true && <PieceScans units={units} onUnits={setUnits} amongFields />}
        <ArrivedBox
          label={words.record.inUnit(copy.arrived, pluralOf(each === item.sku_size ? item.sku : item.unit))}
          error={missing.at("received") ?? wrong}
          isScanned={units.length > 0}
          value={arrived}
          onArrived={setArrived}
        />
        <Field label={copy.note} className={classes(form.field, form.wide)} error={missing.at("note")}>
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
      {ready && isShort && <Note>{copy.short(short())}</Note>}
      <Refused errors={copy.errors} failed={failure} boxes={BOXES} />
      <ActionBar
        cancel={
          <CancelButton
            onClick={() => {
              onDone(null);
            }}
          />
        }
      >
        <Button
          variant="primary"
          busy={busy}
          onClick={missing.press(() => {
            if (isShort) ask();
            else void record(receipt());
          })}
        >
          {copy.confirm}
        </Button>
      </ActionBar>
      {asking && (
        <ConfirmSheet
          act="stock.lost"
          yes={copy.confirm}
          title={copy.lost(short())}
          tone="danger"
          onYes={() => recordLost(receipt())}
          onNo={close}
        />
      )}
    </>
  );
}

const nameOf = (stock: Stock, transfer: Transfer): string =>
  stock.consumables.find((each) => each.code === transfer.consumable_code)?.name ?? transfer.consumable_code;

export function ReceivingDrawer({ stock, transfer, onDone }: ReceivingProps) {
  return (
    <Drawer
      title={copy.receiveLabel(nameOf(stock, transfer), placeName(stock, transfer.to))}
      sub={copy.sentFrom(placeName(stock, transfer.from))}
      onClose={() => {
        onDone(null);
      }}
    >
      <Receiving stock={stock} transfer={transfer} onDone={onDone} />
    </Drawer>
  );
}
