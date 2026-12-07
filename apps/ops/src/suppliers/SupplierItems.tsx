// What a supplier supplies (docs/decisions/0165-suppliers.md), in its record: for each stock code their code, the price
// of one SKU in their currency and the GST on it, the pack it comes in, the least they take, and the lead time they
// promise (docs/decisions/0372-skus-and-supplier-gst.md). A line opens its values, each changed where it reads, and
// removing it takes it off their list once asked.

import { pluralOf, sizedName, type Sku } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { ChoiceOptions, Field, Select, TextInput } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { Note } from "@maneman/ui/Note";
import { TextButton } from "@maneman/ui/TextLink";
import { chargesGst } from "@rules/policy/suppliers.ts";
import { inCurrency, paiseFromRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { AddForm } from "@maneman/ui/AddForm";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { ChoiceRow, figureOrNone, FigureRow, TextRow } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { suppliersApi, type Supplier, type SupplierItem, type Suppliers } from "./suppliers-api.ts";
import styles from "./suppliers.module.css";

const copy = settings.suppliers;
const words = copy.item;
const AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/;

type Item = Supplier["items"][number];

interface Props {
  readonly suppliers: Suppliers;
  readonly supplier: Supplier;
  readonly onSaved: (suppliers: Suppliers) => void;
}

/** The GST most of what we buy carries, which a new item starts at. */
const USUAL_GST = "18";

const rateChoices = (suppliers: Suppliers) =>
  suppliers.gst_rates.map((rate) => [String(rate), words.gstRate(rate)] as const);

/** "Solvent (250 ml) · Rs. 650 per bottle + 18% GST · Minimum order 24 bottles · 21 days" */
const itemLine = (name: string, sku: string, item: Item, supplier: Supplier) =>
  [
    name,
    words.perSku(inCurrency(item.unit_price, supplier.currency), sku) +
      (chargesGst(supplier) ? words.plusGst(item.gst_percent) : ""),
    ...(item.pack_size > 1 ? [words.packOf(words.amount(item.pack_size, sku))] : []),
    `${words.minimum} ${words.amount(item.minimum_order, sku)}`,
    words.days(item.lead_time_days),
  ].join(" · ");

interface ItemProps extends Props {
  readonly item: Item;
  readonly name: string;
  readonly sku: string;
}

/** One stock code's values, each changed where it reads, and its removal. */
function ItemRecord(props: ItemProps) {
  const { suppliers, supplier, item, name, sku, onSaved } = props;
  const mayChange = useAccess().mayCall("POST /api/suppliers/{id}/items");
  const save = async (change: Partial<SupplierItem>) => {
    const answer = await suppliersApi.setSupplierItem(supplier.id, { ...item, ...change });
    if (!answer.ok) return errorText(copy.errors, answer);
    onSaved(answer.body);
    return null;
  };
  const whole = (field: "pack_size" | "minimum_order" | "lead_time_days", least: number) => (typed: string) => {
    const figure = figureOrNone(typed);
    return figure === undefined || figure === null || figure < least
      ? Promise.resolve(copy.errors[field])
      : save({ [field]: figure });
  };
  return (
    <div className={styles.item} role="group" aria-label={name}>
      <TextRow
        label={words.rows.theirCode}
        value={item.their_code ?? ""}
        shown={item.their_code ?? copy.rows.none}
        maxLength={40}
        mayChange={mayChange}
        save={(typed) => save({ their_code: typed.trim() === "" ? null : typed.trim() })}
      />
      <FigureRow
        label={words.rows.price(sku, chargesGst(supplier))}
        value={item.unit_price / 100}
        shown={inCurrency(item.unit_price, supplier.currency)}
        unit={supplier.currency}
        mayChange={mayChange}
        save={(typed) =>
          AMOUNT.test(typed.trim())
            ? save({ unit_price: paiseFromRupees(typed) })
            : Promise.resolve(copy.errors.unit_price)
        }
      />
      {chargesGst(supplier) && (
        <ChoiceRow
          label={words.gst}
          value={String(item.gst_percent)}
          choices={rateChoices(suppliers)}
          mayChange={mayChange}
          save={(rate) => save({ gst_percent: Number(rate) })}
        />
      )}
      <FigureRow
        label={words.rows.pack}
        value={item.pack_size}
        shown={words.amount(item.pack_size, sku)}
        unit={pluralOf(sku)}
        mayChange={mayChange}
        save={whole("pack_size", 1)}
      />
      <FigureRow
        label={words.minimum}
        value={item.minimum_order}
        shown={words.amount(item.minimum_order, sku)}
        unit={pluralOf(sku)}
        mayChange={mayChange}
        save={whole("minimum_order", 1)}
      />
      <FigureRow
        label={words.rows.lead}
        value={item.lead_time_days}
        shown={words.days(item.lead_time_days)}
        unit={copy.rows.days}
        mayChange={mayChange}
        save={whole("lead_time_days", 0)}
      />
      <RemoveItem {...props} />
    </div>
  );
}

/** A stock code's removal from the supplier's list, once asked. */
function RemoveItem({ supplier, item, name, onSaved }: ItemProps) {
  if (!useAccess().mayCall("POST /api/suppliers/{id}/items/{code}/remove")) return null;
  return (
    <div className={form.recordFoot}>
      <DeleteAction
        name={name}
        tone="danger"
        words={{ ...words.removing, warning: (item: string) => words.removeQuestion(item, supplier.name) }}
        send={() => suppliersApi.removeSupplierItem(supplier.id, item.consumable_code)}
        refusal={(code) => errorText(copy.errors, { code })}
        onDeleted={onSaved}
      />
    </div>
  );
}

interface Draft {
  readonly code: string;
  readonly theirCode: string;
  readonly price: string;
  readonly gst: string;
  readonly pack: string;
  readonly minimum: string;
  readonly lead: string;
}

/** A new item's boxes: the stock code, then its figures in its SKU. */
function ItemFields(props: {
  readonly suppliers: Suppliers;
  readonly supplier: Supplier;
  readonly unlisted: Suppliers["consumables"];
  readonly draft: Draft;
  readonly onDraft: (draft: Draft) => void;
}) {
  const { suppliers, supplier, unlisted, draft, onDraft } = props;
  const sku = unlisted.find((each) => each.code === draft.code)?.sku ?? "";
  const gst = chargesGst(supplier);
  const box = (field: "theirCode" | "price" | "pack" | "minimum" | "lead", label: string, name: string) => (
    <Field label={label} className={form.field} box={name}>
      {(control) => (
        <TextInput
          {...control}
          width="figure"
          maxLength={12}
          value={draft[field]}
          onChange={(event) => {
            onDraft({ ...draft, [field]: event.target.value });
          }}
        />
      )}
    </Field>
  );
  return (
    <div className={form.fields}>
      <Field label={words.consumable} className={classes(form.field, form.wide)} box="consumable_code">
        {(control) => (
          <Select
            {...control}
            width="choice"
            value={draft.code}
            onChange={(event) => {
              onDraft({ ...draft, code: event.target.value });
            }}
          >
            {unlisted.map((each) => (
              <option key={each.code} value={each.code}>
                {sizedName(each.name, each)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {box("theirCode", words.theirCode, "their_code")}
      {box("price", words.price(supplier.currency, sku, gst), "unit_price")}
      {gst && (
        <Field label={words.gst} className={form.field} box="gst_percent">
          {(control) => (
            <Select
              {...control}
              width="figure"
              value={draft.gst}
              onChange={(event) => {
                onDraft({ ...draft, gst: event.target.value });
              }}
            >
              <ChoiceOptions choices={rateChoices(suppliers)} />
            </Select>
          )}
        </Field>
      )}
      {box("pack", words.pack(sku), "pack_size")}
      {box("minimum", words.minimumOf(sku), "minimum_order")}
      {box("lead", words.lead, "lead_time_days")}
    </div>
  );
}

/** A stock code the supplier does not list yet, with its figures. */
function AddItem(props: Props & { readonly onDone: () => void }) {
  const { suppliers, supplier } = props;
  const unlisted = suppliers.consumables.filter(
    (each) => !supplier.items.some((item) => item.consumable_code === each.code),
  );
  const [draft, setDraft] = useState<Draft>({
    code: unlisted[0]?.code ?? "",
    theirCode: "",
    price: "",
    gst: USUAL_GST,
    pack: "1",
    minimum: "1",
    lead: "",
  });
  if (unlisted.length === 0) return <Note>{words.allListed}</Note>;
  return (
    <AddForm
      title={words.addOne}
      words={copy.form}
      errors={copy.errors}
      boxes={[
        "consumable_code",
        "their_code",
        "unit_price",
        "gst_percent",
        "pack_size",
        "minimum_order",
        "lead_time_days",
      ]}
      send={() =>
        suppliersApi.setSupplierItem(supplier.id, {
          consumable_code: draft.code,
          their_code: draft.theirCode.trim() === "" ? null : draft.theirCode.trim(),
          unit_price: paiseFromRupees(draft.price),
          gst_percent: chargesGst(supplier) ? Number(draft.gst) : 0,
          pack_size: Number(draft.pack),
          minimum_order: Number(draft.minimum),
          lead_time_days: Number(draft.lead),
        })
      }
      onAdded={(next) => {
        props.onSaved(next);
        props.onDone();
      }}
      onCancel={props.onDone}
    >
      <ItemFields suppliers={suppliers} supplier={supplier} unlisted={unlisted} draft={draft} onDraft={setDraft} />
    </AddForm>
  );
}

export function SupplierItems(props: Props) {
  const { suppliers, supplier } = props;
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const mayAdd = useAccess().mayCall("POST /api/suppliers/{id}/items");
  const listed = (code: string): (Sku & { readonly name: string }) | undefined =>
    suppliers.consumables.find((each) => each.code === code);
  return (
    <section className={styles.items} aria-labelledby="supplier-items">
      <h3 id="supplier-items" className={styles.itemsTitle}>
        {words.title(supplier.name)}
      </h3>
      {supplier.items.length === 0 && <EmptyState look="panel" line={words.none} />}
      <ul className={styles.itemList}>
        {supplier.items.map((item) => {
          const stocked = listed(item.consumable_code);
          const name = stocked === undefined ? item.consumable_code : sizedName(stocked.name, stocked);
          const sku = stocked?.sku ?? "";
          const isOpen = open === item.consumable_code;
          return (
            <li key={item.consumable_code}>
              <TextButton
                compact
                aria-expanded={isOpen}
                onClick={() => {
                  setOpen(isOpen ? null : item.consumable_code);
                }}
              >
                {keptWhole(itemLine(name, sku, item, supplier))}
              </TextButton>
              {isOpen && <ItemRecord {...props} item={item} name={name} sku={sku} />}
            </li>
          );
        })}
      </ul>
      {mayAdd &&
        (adding ? (
          <AddItem
            {...props}
            onDone={() => {
              setAdding(false);
            }}
          />
        ) : (
          <Button
            icon={ACTION_ICONS.plus}
            variant="outline"
            size="small"
            onClick={() => {
              setAdding(true);
            }}
          >
            {words.addOne}
          </Button>
        ))}
    </section>
  );
}
