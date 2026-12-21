// A new purchase order (docs/decisions/0166-purchase-orders.md): a supplier, and lines of what it lists, in SKUs, each
// at least its minimum, at the price it lists; the total with its GST shown before it is drafted. Drafting sends
// nothing to the supplier: an order goes out only once approved and marked sent.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field, Fieldset, Select, TextInput } from "@maneman/ui/Field";
import { Note } from "@maneman/ui/Note";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { sizedName } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { gstOn } from "@rules/config/gst.ts";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { purchasing as copy } from "../content/purchasing.ts";
import { ItemLine } from "../lib/ItemLine.tsx";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import type { Orders } from "./types.ts";
import styles from "./purchasing.module.css";
import { FormRefusal, Refusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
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
  const times = price === null || listed === undefined || listed.sku_cost === 0 ? 0 : price / listed.sku_cost;
  const questioned =
    price !== null && currency === "INR" && times >= FAR_ABOVE && item !== undefined && listed !== undefined;
  const minimum =
    item === undefined || price === null
      ? undefined
      : copy.draft.minimum(item.minimum_order, item.pack_size, sku, inCurrency(price, currency));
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
      maxLength={7}
      quantity={line.quantity}
      onQuantity={(quantity) => {
        props.onLine({ ...line, quantity });
      }}
      removeLabel={copy.draft.removeLine(named(line.code))}
      onRemove={props.onRemove}
    >
      {questioned && (
        <Refusal
          className={form.error}
          said={copy.draft.farAbove(
            inCurrency(price, currency),
            sku,
            Math.round(times),
            inCurrency(listed.sku_cost, "INR"),
          )}
        />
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

/** The order's lines, each of a stock code the supplier lists, and a way to add the next it lists. */
function LinesEditor(props: {
  supplier: Supplier;
  lines: readonly Line[];
  consumable: (code: string) => Orders["consumables"][number] | undefined;
  onLines: (lines: readonly Line[]) => void;
}) {
  const { supplier, lines, consumable, onLines } = props;
  const add = useRef<HTMLButtonElement>(null);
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
      <FormActions>
        <Button
          ref={add}
          icon={ACTION_ICONS.plus}
          variant="outline"
          size="small"
          onClick={() => {
            const next = supplier.items.find((each) => !lines.some((line) => line.code === each.consumable_code));
            if (next !== undefined)
              onLines([...lines, { code: next.consumable_code, quantity: String(next.minimum_order) }]);
          }}
        >
          {copy.draft.addLine}
        </Button>
      </FormActions>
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

export function DraftOrder({
  orders,
  onDrafted,
}: {
  orders: Orders;
  onDrafted: (orders: Orders, said: string) => void;
}) {
  const stocked = orders.suppliers.filter((each) => each.items.length > 0);
  const [supplierId, setSupplierId] = useState(stocked[0]?.id ?? "");
  const supplier = stocked.find((each) => each.id === supplierId);
  const [lines, setLines] = useState(() => firstLine(supplier));
  const [expected, setExpected] = useState("");
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  if (supplier === undefined) return <Note>{copy.draft.noItems}</Note>;
  const pick = (id: string) => {
    setSupplierId(id);
    setLines(firstLine(stocked.find((each) => each.id === id)));
  };
  const consumable = (code: string) => orders.consumables.find((each) => each.code === code);
  const ready = lines.length > 0 && lines.every(isWhole);
  const draft = async () => {
    setFailure(null);
    const body = {
      supplier_id: supplier.id,
      lines: lines.map((line) => ({ consumable_code: line.code, quantity: Number(line.quantity) })),
      expected_on: expected === "" ? null : expected,
      note: note.trim() === "" ? null : note.trim(),
    };
    const answer = await purchasingApi.draftOrder(body);
    if (!answer.ok) {
      setFailure({ code: answer.code, fields: answer.fields });
      return;
    }
    // A drafted order clears the form, so the same lines are not drafted twice.
    pick(supplier.id);
    setExpected("");
    setNote("");
    onDrafted(answer.body, copy.draft.drafted);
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
        <LinesEditor supplier={supplier} lines={lines} consumable={consumable} onLines={setLines} />
        <WhenAndNote
          expected={expected}
          note={note}
          onExpected={setExpected}
          onNote={setNote}
          refused={(box) => boxError(copy.errors, failure, box)}
        />
      </Fieldset>
      <OrderTotal supplier={supplier} lines={lines} />
      <FormActions>
        <Button
          icon={ACTION_ICONS.filePlus}
          variant="primary"
          size="small"
          busy={busy}
          disabled={!ready}
          onClick={() => void once(draft)}
        >
          {copy.draft.send}
        </Button>
      </FormActions>
      <FormRefusal
        className={form.error}
        errors={copy.errors}
        failure={failure}
        boxes={["supplier_id", "expected_on", "note"]}
      />
    </div>
  );
}
