// What a supplier supplies, as its page's Items tab: a table, each blank figure a badge. A row opens that item in a
// right drawer, each figure changed where it reads (docs/decisions/0212-editing-in-place.md). Add items picks many at
// once from a table of the items it does not list, as Tasks chooses rows; their price and lead time are left to fill
// in (docs/decisions/0165-suppliers.md).

import { pluralOf, sizedName, skuName } from "@maneman/web-kit/figures";
import { VERBS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Checkbox } from "@maneman/ui/Field";
import { EmptyState } from "@maneman/ui/EmptyState";
import { FormActions } from "@maneman/ui/FormActions";
import { Drawer } from "@maneman/ui/Drawer";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { Refused } from "@maneman/ui/Refusal";
import { CHOOSE, ChooseAll, FIGURE, RowOpener, Table } from "@maneman/ui/Table";
import { Narrowing, TableEnd } from "@maneman/ui/TableTools";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useRowSelection, type KeptChoice } from "@maneman/ui/useRowSelection";
import { useTableView } from "@maneman/ui/useTableView";
import { tables } from "@maneman/ui/words";
import { chargesGst, SUPPLIER_BOUNDS } from "@rules/policy/suppliers.ts";
import { inCurrency, paiseFromRupees, rupeesTyped } from "@maneman/web-kit/money";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useMemo, useState } from "react";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { figureOrNone, ValueRow } from "@maneman/ui/ValueRow";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { useSaid } from "../lib/said.ts";
import { suppliersApi, type Supplier, type SupplierItem, type Suppliers } from "./suppliers-api.ts";
import styles from "./suppliers.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = settings.suppliers;
const words = copy.item;
const AMOUNT = /^\d{1,9}(?:\.\d{1,2})?$/;

type Item = Supplier["items"][number];
type Consumable = Suppliers["consumables"][number];

interface Props {
  readonly suppliers: Suppliers;
  readonly supplier: Supplier;
  readonly onSaved: (suppliers: Suppliers) => void;
}

const rateChoices = (suppliers: Suppliers) =>
  suppliers.gst_rates.map((rate) => [String(rate), words.gstRate(rate)] as const);

/** A figure not yet filled in, said where the figure would read. */
const Blank = ({ children }: { children: string }) => <Badge tone={STATE_TONES.offer.unpriced}>{children}</Badge>;

/** What one item's rows do: each sends the item whole, its one value changed. */
function useItemWrites({ supplier, item, onSaved }: Omit<Props, "suppliers"> & { readonly item: Item }) {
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
  // As it was, whole: a price or a lead time not set then is not set again.
  return { save, whole, undo: () => () => save({}) };
}

/** One item's figures, each with its Change, a blank one reading "Not set"; Remove, asked first, at the foot. */
function ItemRecord(props: Props & { readonly item: Item; readonly name: string; readonly sku: string }) {
  const { suppliers, supplier, item, name, sku, onSaved } = props;
  const mayChange = useAccess().mayCall("POST /api/suppliers/{id}/items");
  const { save, whole, undo } = useItemWrites(props);
  return (
    <div className={form.record} role="group" aria-label={name}>
      <ValueRow
        kind="words"
        label={words.rows.theirCode}
        value={item.their_code ?? ""}
        shown={item.their_code ?? copy.rows.none}
        maxLength={40}
        mayChange={mayChange}
        undo={undo}
        save={(typed) => save({ their_code: typed.trim() === "" ? null : typed.trim() })}
      />
      <ValueRow
        kind="figure"
        label={words.rows.price(sku, chargesGst(supplier))}
        value={item.unit_price === null ? null : rupeesTyped(item.unit_price)}
        shown={item.unit_price === null ? words.notSet : inCurrency(item.unit_price, supplier.currency)}
        before={supplier.currency}
        mayChange={mayChange}
        undo={undo}
        save={(typed) =>
          AMOUNT.test(typed.trim())
            ? save({ unit_price: paiseFromRupees(typed) })
            : Promise.resolve(copy.errors.unit_price)
        }
      />
      {chargesGst(supplier) && (
        <ValueRow
          kind="choice"
          label={words.gst}
          value={String(item.gst_percent)}
          choices={rateChoices(suppliers)}
          mayChange={mayChange}
          undo={undo}
          save={(rate) => save({ gst_percent: Number(rate) })}
        />
      )}
      <ValueRow
        kind="figure"
        label={words.rows.pack}
        value={item.pack_size}
        shown={words.amount(item.pack_size, sku)}
        unit={pluralOf(sku)}
        mayChange={mayChange}
        undo={undo}
        save={whole("pack_size", 1)}
      />
      <ValueRow
        kind="figure"
        label={words.minimum}
        value={item.minimum_order}
        shown={words.amount(item.minimum_order, sku)}
        unit={pluralOf(sku)}
        mayChange={mayChange}
        undo={undo}
        save={whole("minimum_order", 1)}
      />
      <ValueRow
        kind="figure"
        label={words.rows.lead}
        value={item.lead_time_days}
        shown={item.lead_time_days === null ? words.notSet : words.days(item.lead_time_days)}
        unit={copy.rows.days}
        mayChange={mayChange}
        undo={undo}
        save={whole("lead_time_days", 0)}
      />
      {mayChange && <RemoveItem supplier={supplier} code={item.consumable_code} name={name} onSaved={onSaved} />}
    </div>
  );
}

/** The item taken off the supplier's list, asked first. */
function RemoveItem(props: Omit<Props, "suppliers"> & { readonly code: string; readonly name: string }) {
  const { supplier, code, name, onSaved } = props;
  return (
    <div className={form.recordFoot}>
      <DeleteAction
        name={name}
        tone="danger"
        words={{ ...words.removing, warning: (each: string) => words.removeQuestion(each, supplier.name) }}
        send={() => suppliersApi.removeSupplierItem(supplier.id, code)}
        refusal={(refused) => errorText(copy.errors, { code: refused })}
        onDeleted={onSaved}
      />
    </div>
  );
}

/** The items it does not list, a box a row, as Tasks chooses its rows; `choice` is kept as a search hides rows. */
function PickTable(props: {
  readonly shown: readonly Consumable[];
  readonly busy: boolean;
  readonly choice: KeptChoice;
}) {
  const { shown, busy } = props;
  // Keyed by the codes shown, not the list itself, which is drawn afresh each time.
  const shownCodes = shown.map((each) => each.code).join("\n");
  const keys = useMemo(() => (shownCodes === "" ? [] : shownCodes.split("\n")), [shownCodes]);
  const selection = useRowSelection(keys, [], props.choice);
  return (
    <Table fixed controls>
      <thead>
        <tr>
          <th scope="col" className={CHOOSE}>
            <ChooseAll
              label={tables.chooseAll}
              checked={selection.all}
              some={selection.selected.size > 0 && !selection.all}
              onChange={selection.toggleAll}
              disabled={busy}
            />
          </th>
          <th scope="col">{words.consumable}</th>
          <th scope="col" className={styles.sku}>
            {settings.consumables.skuColumn}
          </th>
        </tr>
      </thead>
      <tbody>
        {shown.map((each) => (
          <tr key={each.code} className={classes(selection.selected.has(each.code) && styles.chosen)}>
            <td className={CHOOSE}>
              <Checkbox
                aria-label={tables.choose(sizedName(each.name, each))}
                checked={selection.selected.has(each.code)}
                disabled={busy}
                onChange={(event) => {
                  selection.toggle(each.code, (event.nativeEvent as { shiftKey?: boolean }).shiftKey === true);
                }}
              />
            </td>
            <th scope="row">{sizedName(each.name, each)}</th>
            <td>{skuName(each)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** More items than this take a search. */
const SEARCH_FROM = 10;

/** Many items put on its list at once, their price and lead time left blank to fill in. */
function AddItems(props: {
  readonly supplier: Supplier;
  readonly unlisted: readonly Consumable[];
  readonly onAdded: (suppliers: Suppliers, count: number) => void;
  readonly onClose: () => void;
}) {
  const { supplier, unlisted, onAdded, onClose } = props;
  const choice = useState<ReadonlySet<string>>(new Set());
  const chosen = unlisted.map((each) => each.code).filter((code) => choice[0].has(code));
  const tooMany = chosen.length > SUPPLIER_BOUNDS.itemsAtOnce;
  const view = useTableView(
    unlisted,
    [],
    unlisted.length > SEARCH_FROM ? { search: (each) => sizedName(each.name, each) } : {},
  );
  const [busy, once] = useOneAtATime();
  const [failure, setFailure] = useState<Failure | null>(null);
  const add = () =>
    once(async () => {
      setFailure(null);
      const answer = await suppliersApi.addSupplierItems(supplier.id, chosen);
      if (!answer.ok) {
        setFailure({ code: answer.code, fields: answer.fields });
        return;
      }
      onAdded(answer.body, chosen.length);
    });
  return (
    <Drawer
      title={words.addItemsTo(supplier.name)}
      onClose={onClose}
      busy={busy}
      foot={
        <>
          <Refused errors={copy.errors} failed={failure} />
          <FormActions>
            {chosen.length > 0 && (
              <Note>
                {tables.chosen(chosen.length)}
                {tooMany && ` · ${words.atOnce}`}
              </Note>
            )}
            <CancelButton onClick={onClose} />
            <Button variant="primary" busy={busy} disabled={chosen.length === 0 || tooMany} onClick={() => void add()}>
              {chosen.length === 0 ? words.addItems : words.addCount(chosen.length)}
            </Button>
          </FormActions>
        </>
      }
    >
      {view.searchable && <Narrowing view={view} label={words.find} search={words.find} />}
      {view.matching > 0 && <PickTable shown={view.shown} busy={busy} choice={choice} />}
      <TableEnd view={view} />
    </Drawer>
  );
}

/** Its items, a row each, each blank figure a badge; a row's name opens the item. */
function ItemTable(props: {
  readonly supplier: Supplier;
  readonly nameOf: (code: string) => string;
  readonly skuOf: (code: string) => string;
  readonly onOpen: (code: string) => void;
}) {
  const { supplier, nameOf, skuOf, onOpen } = props;
  return (
    <Table>
      <thead>
        <tr>
          <th scope="col">{words.consumable}</th>
          <th scope="col">{words.columns[2]}</th>
          <th scope="col">{words.columns[4]}</th>
          <th scope="col">{words.columns[5]}</th>
        </tr>
      </thead>
      <tbody>
        {supplier.items.map((item) => {
          const sku = skuOf(item.consumable_code);
          return (
            <tr key={item.consumable_code}>
              <th scope="row">
                <RowOpener
                  onOpen={() => {
                    onOpen(item.consumable_code);
                  }}
                >
                  {nameOf(item.consumable_code)}
                </RowOpener>
              </th>
              <td className={FIGURE}>
                {item.unit_price === null ? (
                  <Blank>{words.noPrice}</Blank>
                ) : (
                  words.perSku(inCurrency(item.unit_price, supplier.currency), sku)
                )}
              </td>
              <td className={FIGURE}>{words.amount(item.minimum_order, sku)}</td>
              <td className={FIGURE}>
                {item.lead_time_days === null ? <Blank>{words.noLead}</Blank> : words.days(item.lead_time_days)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

export function SupplierItems(props: Props) {
  const { suppliers, supplier, onSaved } = props;
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [said, say] = useSaid();
  const mayAdd = useAccess().mayCall("POST /api/suppliers/{id}/items/add");
  const stockedAs = (code: string) => suppliers.consumables.find((each) => each.code === code);
  const nameOf = (code: string) => {
    const stocked = stockedAs(code);
    return stocked === undefined ? code : sizedName(stocked.name, stocked);
  };
  const skuOf = (code: string) => stockedAs(code)?.sku ?? "";
  const unlisted = suppliers.consumables.filter(
    (each) => !supplier.items.some((item) => item.consumable_code === each.code),
  );
  const opened = supplier.items.find((item) => item.consumable_code === open);
  return (
    <Panel
      titleId="supplier-items"
      title={copy.tabs.items}
      actions={
        mayAdd &&
        unlisted.length > 0 && (
          <Button
            icon={VERBS.add}
            variant="secondary"
            size="small"
            aria-expanded={adding}
            onClick={() => {
              setAdding(true);
              say(null);
            }}
          >
            {words.addItems}
          </Button>
        )
      }
    >
      {supplier.items.length === 0 ? (
        <EmptyState look="panel" line={words.none} />
      ) : (
        <ItemTable supplier={supplier} nameOf={nameOf} skuOf={skuOf} onOpen={setOpen} />
      )}
      {mayAdd && unlisted.length === 0 && <Note>{words.allListed}</Note>}
      {opened !== undefined && (
        <Drawer
          title={nameOf(opened.consumable_code)}
          sub={supplier.name}
          onClose={() => {
            setOpen(null);
          }}
        >
          <ItemRecord
            {...props}
            item={opened}
            name={nameOf(opened.consumable_code)}
            sku={skuOf(opened.consumable_code)}
          />
        </Drawer>
      )}
      {adding && (
        <AddItems
          supplier={supplier}
          unlisted={unlisted}
          onClose={() => {
            setAdding(false);
          }}
          onAdded={(next, count) => {
            onSaved(next);
            setAdding(false);
            say(words.added(count));
          }}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
