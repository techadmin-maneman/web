// A new purchase order (docs/decisions/0166-purchase-orders.md): a supplier, and lines of what it lists, in SKUs, each
// at least its minimum, at the price it lists; the total with its GST shown before it is drafted. Drafting sends
// nothing to the supplier: an order goes out only once approved and marked sent.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { Field, Fieldset, Select, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { sizedName } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { gstOn } from "@rules/config/gst.ts";
import { useContext, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { purchasing as copy } from "../content/purchasing.ts";
import { AddLine } from "../lib/AddLine.tsx";
import { ItemLine } from "../lib/ItemLine.tsx";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { classes } from "@maneman/ui/classes";
import type { Orders } from "./types.ts";
import styles from "./purchasing.module.css";
import { Refused, Refusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { purchasingApi } from "./purchasing-api.ts";
import { totalWords } from "./order-words.ts";

interface Line {
  readonly code: string;
  readonly quantity: string;
}

const WHOLE = /^\d{1,7}$/;

/** An order's lines as it starts: the supplier's first item, at its minimum. */
const firstLine = (supplier: Supplier | undefined): readonly Line[] =>
  (supplier?.items ?? [])
    .slice(0, 1)
    .map((item) => ({ code: item.consumable_code, quantity: String(item.minimum_order) }));

/** Whether a line asks for some, in whole SKUs. */
const isWhole = (line: Line) => WHOLE.test(line.quantity.trim()) && Number(line.quantity) > 0;

/** How many times over Settings' cost a supplier's price must be to be questioned. */
const FAR_ABOVE = 5;

function LineBoxes(props: {
  line: Line;
  items: Orders["suppliers"][number]["items"];
  currency: string;
  consumable: (code: string) => Orders["consumables"][number] | undefined;
  onLine: (line: Line) => void;
  onRemove: () => void;
  /** Whether a press found it with no figure. */
  pressed: boolean;
}) {
  const { line, items, currency, consumable } = props;
  const item = items.find((each) => each.consumable_code === line.code);
  const listed = consumable(line.code);
  const sku = listed?.sku ?? "";
  const named = (code: string) => {
    const each = consumable(code);
    return each === undefined ? code : sizedName(each.name, each);
  };
  const price = item?.unit_price ?? null;
  // No cost to judge by, as one who reads only their own places is shown none: nothing is questioned.
  const cost = listed?.sku_cost ?? 0;
  const times = price === null || cost === 0 ? 0 : price / cost;
  const questioned =
    price !== null && currency === "INR" && times >= FAR_ABOVE && item !== undefined && listed !== undefined;
  const priced =
    item === undefined || price === null
      ? undefined
      : copy.draft.minimum(item.minimum_order, item.pack_size, sku, inCurrency(price, currency));
  const minimum = item !== undefined && price === null ? copy.draft.noPrice : priced;
  return (
    <ItemLine
      words={copy.draft}
      items={items.map((each) => [each.consumable_code, named(each.consumable_code)] as const)}
      code={line.code}
      onCode={(code) => {
        props.onLine({ ...line, code });
      }}
      label={copy.draft.quantity(sku)}
      hint={minimum}
      error={props.pressed && !isWhole(line) ? "" : null}
      maxLength={7}
      quantity={line.quantity}
      onQuantity={(quantity) => {
        props.onLine({ ...line, quantity });
      }}
      removeLabel={copy.draft.removeLine(named(line.code))}
      onRemove={props.onRemove}
    >
      {questioned && (
        <Refusal className={form.error} said={copy.draft.farAbove(Math.round(times), inCurrency(cost, "INR"))} />
      )}
    </ItemLine>
  );
}

type Supplier = Orders["suppliers"][number];

/** The supplier ordered from: only those that list something. */
function SupplierPick(props: {
  stocked: readonly Supplier[];
  supplierId: string;
  onPick: (id: string) => void;
  error: string | null;
}) {
  const { stocked, supplierId, onPick } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.draft.supplier} className={form.field} error={props.error}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={supplierId}
            onChange={(event) => {
              onPick(event.target.value);
            }}
          >
            {stocked.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

/** The order as drafted: whole SKUs per line, and a blank date or note sent as none. */
function draftBody(draft: {
  supplierId: string;
  lines: readonly Line[];
  expected: string;
  note: string;
  placeId: string;
}) {
  return {
    supplier_id: draft.supplierId,
    lines: draft.lines.map((line) => ({ consumable_code: line.code, quantity: Number(line.quantity) })),
    expected_on: draft.expected === "" ? null : draft.expected,
    note: draft.note.trim() === "" ? null : draft.note.trim(),
    delivery_place_id: draft.placeId,
  };
}

/** The open places an order may be delivered to: the warehouse, then hubs and stockrooms, in the tree's order. */
const openPlaces = (orders: Orders) => orders.delivery_places.filter((each) => each.active);

/** Where the supplier delivers, its address beneath as the order will print it. */
function PlacePick(props: { orders: Orders; placeId: string; onPick: (id: string) => void }) {
  const { placeId, onPick } = props;
  const places = openPlaces(props.orders);
  const place = places.find((each) => each.id === placeId);
  const address = place?.kind === "warehouse" ? props.orders.letterhead?.deliver_to : place?.delivery_address;
  return (
    <div className={form.fields}>
      <Field
        label={copy.draft.deliveredTo}
        className={form.field}
        hint={place === undefined ? undefined : <span className={styles.address}>{address ?? copy.draft.notSet}</span>}
      >
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={placeId}
            onChange={(event) => {
              onPick(event.target.value);
            }}
          >
            {places.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

/** The words for a refused draft, naming the unpriced line's item or the place with no address. */
function draftErrors(
  failure: Failure | null,
  draft: { lines: readonly Line[]; orders: Orders; supplier: string; placeId: string },
) {
  const unpriced = /^lines\.(\d+)\.unit_price$/.exec(failure?.fields?.[0] ?? "");
  const code = unpriced === null ? undefined : draft.lines[Number(unpriced[1])]?.code;
  const each = draft.orders.consumables.find((consumable) => consumable.code === code);
  const place = draft.orders.delivery_places.find((one) => one.id === draft.placeId)?.name ?? "";
  const item = each === undefined ? (code ?? "") : sizedName(each.name, each);
  return {
    ...copy.errors,
    unit_price: copy.draft.unpriced(item, draft.supplier),
    delivery_place_id: copy.draft.noAddress(place),
  };
}

/** The order's lines, each of a stock code the supplier lists, and a way to add the next it lists. */
function LinesEditor(props: {
  supplier: Supplier;
  lines: readonly Line[];
  consumable: (code: string) => Orders["consumables"][number] | undefined;
  onLines: (lines: readonly Line[]) => void;
  /** Whether a press found no line, or one with no figure. */
  pressed: boolean;
}) {
  const { supplier, lines, consumable, onLines } = props;
  const add = useRef<HTMLButtonElement>(null);
  const changed = useContext(DrawerChanged);
  return (
    <>
      <div className={styles.lines}>
        {lines.map((line, index) => (
          <LineBoxes
            // By its place, so a line keeps the keyboard as its item changes.
            key={String(index)}
            line={line}
            items={supplier.items}
            currency={supplier.currency}
            consumable={consumable}
            pressed={props.pressed}
            onLine={(next) => {
              onLines(lines.map((each, at) => (at === index ? next : each)));
            }}
            onRemove={() => {
              flushSync(() => {
                onLines(lines.filter((_, at) => at !== index));
              });
              add.current?.focus();
            }}
          />
        ))}
      </div>
      <AddLine
        ref={add}
        missing={props.pressed && lines.length === 0 ? copy.draft.addLine : null}
        onAdd={() => {
          changed();
          const next = supplier.items.find((each) => !lines.some((line) => line.code === each.consumable_code));
          if (next !== undefined)
            onLines([...lines, { code: next.consumable_code, quantity: String(next.minimum_order) }]);
        }}
      >
        {copy.draft.addLine}
      </AddLine>
    </>
  );
}

/** When the supplier promised it, and a note, both optional. */
function WhenAndNote(props: {
  expected: string;
  note: string;
  onExpected: (date: string) => void;
  onNote: (note: string) => void;
  refused: (box: string) => string | null;
}) {
  const { expected, note, onExpected, onNote } = props;
  return (
    <div className={form.fields}>
      <Field label={copy.draft.expected} className={form.field} error={props.refused("expected_on")}>
        {(control) => (
          <TextInput
            {...control}
            type="date"
            value={expected}
            onChange={(event) => {
              onExpected(event.target.value);
            }}
          />
        )}
      </Field>
      <Field label={copy.draft.note} className={classes(form.field, form.wide)} error={props.refused("note")}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={200}
            value={note}
            onChange={(event) => {
              onNote(event.target.value);
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** What the lines come to, but one whose quantity is not a figure: before GST, the GST, and both. */
function OrderTotal({ supplier, lines }: { supplier: Supplier; lines: readonly Line[] }) {
  const amounts = lines.map((line) => {
    const item = supplier.items.find((each) => each.consumable_code === line.code);
    const before = (item?.unit_price ?? 0) * (WHOLE.test(line.quantity.trim()) ? Number(line.quantity) : 0);
    return { before, gst: gstOn(before, item?.gst_percent ?? 0) };
  });
  const before = amounts.reduce((sum, line) => sum + line.before, 0);
  const gst = amounts.reduce((sum, line) => sum + line.gst, 0);
  return <Note>{totalWords(before, gst, supplier.currency)}</Note>;
}

/**
 * The supplier a new order opens on: the one chosen, kept where it lists nothing so the drawer says so, else the first
 * that lists anything.
 */
const openingOn = (stocked: Orders["suppliers"], chosen: string | undefined): string => chosen ?? stocked[0]?.id ?? "";

interface DraftProps {
  readonly orders: Orders;
  readonly onDrafted: (orders: Orders, said: string) => void;
  /** The supplier it opens on, as the supplier's own page opens it. */
  readonly chosen?: string;
}

export function DraftOrder({ orders, onDrafted, chosen }: DraftProps) {
  const stocked = orders.suppliers.filter((each) => each.items.length > 0);
  const [supplierId, setSupplierId] = useState(() => openingOn(stocked, chosen));
  const supplier = stocked.find((each) => each.id === supplierId);
  const [lines, setLines] = useState(() => firstLine(supplier));
  const [expected, setExpected] = useState("");
  const [note, setNote] = useState("");
  const [placeId, setPlaceId] = useState(openPlaces(orders)[0]?.id ?? "central");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const missing = useMissing({ lines: lines.length > 0 && lines.every(isWhole) ? null : "" });
  if (supplier === undefined) return <Note>{copy.draft.noItems}</Note>;
  const pick = (id: string) => {
    setSupplierId(id);
    setLines(firstLine(stocked.find((each) => each.id === id)));
  };
  const consumable = (code: string) => orders.consumables.find((each) => each.code === code);
  const errors = draftErrors(failure, { lines, orders, supplier: supplier.name, placeId });
  const draft = async () => {
    setFailure(null);
    const answer = await purchasingApi.draftOrder(
      draftBody({ supplierId: supplier.id, lines, expected, note, placeId }),
    );
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    // A drafted order clears the form, so the same lines are not drafted twice.
    pick(supplier.id);
    setExpected("");
    setNote("");
    // Drafted but not read again: the page reads for itself after any write.
    onDrafted(answer.body ?? orders, copy.draft.drafted);
  };
  return (
    <div>
      <Fieldset className={form.inDrawer} legend={copy.draft.title} legendLook="hidden" disabled={busy}>
        <SupplierPick
          stocked={stocked}
          supplierId={supplierId}
          onPick={pick}
          error={boxError(copy.errors, failure, "supplier_id")}
        />
        <PlacePick orders={orders} placeId={placeId} onPick={setPlaceId} />
        <LinesEditor
          supplier={supplier}
          lines={lines}
          consumable={consumable}
          onLines={setLines}
          pressed={missing.at("lines") !== null}
        />
        <WhenAndNote
          expected={expected}
          note={note}
          onExpected={setExpected}
          onNote={setNote}
          refused={(box) => boxError(copy.errors, failure, box)}
        />
      </Fieldset>
      <OrderTotal supplier={supplier} lines={lines} />
      <Refused errors={errors} failed={failure} boxes={["supplier_id", "expected_on", "note"]} />
      <FormActions>
        <CancelButton />
        <Button variant="primary" busy={busy} onClick={missing.press(() => once(draft))}>
          {copy.draft.send}
        </Button>
      </FormActions>
    </div>
  );
}
