// Stock · In transit (docs/decisions/0158-transfers-in-transit.md): what was sent to a warehouse, a hub or a stockroom
// and has not arrived. The place it went to receives it, in full or short, with a word on what was lost; the place it
// left can send it back before it arrives. A hair system's pieces that arrived are scanned, and those not scanned
// went missing on the way (docs/decisions/0162-scanning-labels.md).

import { pluralOf } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Panel } from "@maneman/ui/Panel";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button, RowButton } from "@maneman/ui/Button";
import { Field, Fieldset, NumberInput, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { ACTIONS, CellDetail, columnWidth, FIGURE, givesWay, RowActions, Table, TableScroll } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { useTableView } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { indiaDate, shortDate } from "@maneman/web-kit/dates";
import { boxError, errorText, type Failure } from "@maneman/web-kit/refusal";
import { useRef, useState } from "react";
import { type Stock } from "../api.ts";
import { stockTransit as copy } from "../content/stock-transit.ts";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { useAccess } from "../lib/access.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { notWhole } from "../lib/whole.ts";
import { PieceScans } from "./PieceScans.tsx";
import { placeName } from "./StockForm.tsx";
import { stock as words } from "../content/stock.ts";
import { skuOf } from "./holdings.ts";
import { FormRefusal, Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { FormActions } from "@maneman/ui/FormActions";
import { stockApi } from "./stock-api.ts";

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
function useReceipt(transfer: Transfer, onDone: ReceivingProps["onDone"]) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const record = (receipt: ReturnType<typeof receiptOf>) =>
    once(async () => {
      setFailure(null);
      const answer = await stockApi.receiveTransfer(transfer.id, receipt);
      if (answer.ok) onDone(answer.body);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return { failure, busy, record };
}

/** What arrived of one transfer, and a word on it, before it is recorded. */
function Receiving({ stock, transfer, onDone }: ReceivingProps) {
  const item = skuOf(stock, transfer.consumable_code);
  // Whole SKUs sent are counted in as SKUs; a part of one, in its unit.
  const each = transfer.quantity % item.sku_size === 0 ? item.sku_size : 1;
  const [typed, setArrived] = useState(String(transfer.quantity / each));
  const [units, setUnits] = useState<readonly string[]>([]);
  const [note, setNote] = useState("");
  const { failure, busy, record } = useReceipt(transfer, onDone);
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

/** As the table narrows: when it was sent beneath the item, then where from beneath where to. */
const SENT = "early";
const FROM = "first";

function TransferRow(props: { stock: Stock; transfer: Transfer; onReceive: () => void; onSendBack: () => void }) {
  const { stock, transfer } = props;
  const access = useAccess();
  const what = nameOf(stock, transfer);
  const from = placeName(stock, transfer.from);
  const to = placeName(stock, transfer.to);
  const sent = shortDate(indiaDate(transfer.sent_at));
  return (
    <tr>
      <RowHead>
        {keptWhole(what)}
        <CellDetail once={SENT} name={copy.columns[4]}>
          {sent}
        </CellDetail>
      </RowHead>
      <td className={FIGURE}>{words.held(transfer.quantity, skuOf(stock, transfer.consumable_code))}</td>
      <td className={givesWay(FROM)}>{from}</td>
      <td>
        {to}
        <CellDetail once={FROM} name={copy.columns[2]}>
          {from}
        </CellDetail>
      </td>
      <td className={givesWay(SENT)}>{sent}</td>
      <td className={ACTIONS}>
        <RowActions>
          {access.mayCall("POST /api/stock/transfers/{id}/receive") && (
            <RowButton
              icon={ACTION_ICONS.packageCheck}
              aria-label={copy.receiveLabel(what, to)}
              onClick={props.onReceive}
            >
              {copy.receive}
            </RowButton>
          )}
          {access.mayCall("POST /api/stock/transfers/{id}/send-back") && (
            <RowButton icon={ACTION_ICONS.send} aria-label={copy.sendBackLabel(what, from)} onClick={props.onSendBack}>
              {copy.sendBack}
            </RowButton>
          )}
        </RowActions>
      </td>
    </tr>
  );
}

export function InTransit(props: {
  stock: Stock;
  onChanged: (stock: Stock) => void;
  /** Said by the screen: this panel goes with the last transfer received. */
  onSaid: (words: string) => void;
}) {
  const { stock } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  // The row goes, its buttons with it, and the panel with the last: the keyboard goes on to the title still there.
  const onChanged = (next: Stock) => {
    props.onChanged(next);
    goOnFrom(() => heading.current ?? document.getElementById("content"));
  };
  const [receiving, setReceiving] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const transfer = stock.in_transit.find((each) => each.id === receiving);
  const [item, many, from, to, sent] = copy.columns;
  const view = useTableView(stock.in_transit, [
    { label: item, sort: (each: Transfer) => nameOf(stock, each) },
    { label: many, sort: (each: Transfer) => each.quantity, figure: true, width: "count" },
    { label: from, sort: (each: Transfer) => placeName(stock, each.from), width: "amount", givesWay: FROM },
    { label: to, sort: (each: Transfer) => placeName(stock, each.to), width: "amount" },
    {
      label: sent,
      sort: (each: Transfer) => each.sent_at,
      day: (each: Transfer) => indiaDate(each.sent_at),
      width: "short",
      givesWay: SENT,
    },
  ]);
  const sendBack = async (id: string) => {
    setFailure(null);
    const answer = await stockApi.sendBack(id);
    if (answer.ok) onChanged(answer.body);
    else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <Panel titleId="stock-in-transit" title={copy.title} headingRef={heading}>
      <Narrowing view={view} label={copy.narrow} />
      <TableScroll labelledBy="stock-in-transit">
        <Table controls>
          <thead>
            <tr>
              <SortHeads view={view} />
              <th scope="col" className={columnWidth("fit")}>
                <VisuallyHidden>{copy.actions}</VisuallyHidden>
              </th>
            </tr>
          </thead>
          <tbody>
            {view.shown.map((each) => (
              <TransferRow
                key={each.id}
                stock={stock}
                transfer={each}
                onReceive={() => {
                  setReceiving(each.id);
                }}
                onSendBack={() => void sendBack(each.id)}
              />
            ))}
          </tbody>
        </Table>
      </TableScroll>
      <TableEnd view={view} />
      {transfer !== undefined && (
        <ReceivingDrawer
          key={transfer.id}
          stock={stock}
          transfer={transfer}
          onDone={(next) => {
            setReceiving(null);
            if (next === null) return;
            onChanged(next);
            props.onSaid(copy.received);
          }}
        />
      )}
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </Panel>
  );
}
