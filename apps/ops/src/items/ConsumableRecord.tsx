// A consumable's record (docs/decisions/0372-skus-and-supplier-gst.md, 0157-lots-and-expiry.md): its name, SKU, cost,
// the levels each kind of place is low at, and its shelf life, each changed where it reads and sent alone. An empty
// level is no level, never a nought. A tool has its name and cost alone. Retiring, restoring and deleting sit at its foot.

import { amountOf, pluralOf } from "@maneman/web-kit/figures";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { type Consumable, type ConsumableChange, type Consumables } from "../api.ts";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { Fact } from "@maneman/ui/DescriptionList";
import { figureOrNone, ValueRow } from "@maneman/ui/ValueRow";
import form from "@maneman/ui/forms.module.css";
import { RETIRED_ITEM_KEPT } from "../content/item-kept.ts";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { Restoring, Retiring, stateWords } from "./Retirement.tsx";
import { isSize } from "./ConsumableForm.tsx";
import { itemsApi } from "./items-api.ts";
import { NoValue } from "@maneman/ui/NoValue";

const copy = settings.consumables;
const rows = copy.rows;

/** Rupees to the paisa, as typed: "12", "12.5", "12.50". */
const RUPEES = /^\d{1,7}(?:\.\d{1,2})?$/;

type Level = "reorder_kit" | "reorder_store" | "reorder_central";

interface Props {
  readonly consumable: Consumable;
  readonly consumables: Consumables;
  readonly onSaved: (consumables: Consumables) => void;
}

type Save = ReturnType<typeof useSave>;

/** What the record's rows do: send the one value changed, and hand on the list it came back as. */
function useSave({ consumable, consumables, onSaved }: Props) {
  const errors = { ...copy.errors, sku_cost: copy.costUpTo(rupees(consumables.max_unit_cost)) };
  const send = async (change: ConsumableChange) => {
    const answer = await itemsApi.changeConsumable(consumable.code, change);
    if (!answer.ok) return errorText(errors, answer);
    onSaved(answer.body);
    return null;
  };
  return {
    send,
    cost: (typed: string) => {
      const paise = paiseFromRupees(typed);
      if (!RUPEES.test(typed.trim()) || paise > consumables.max_unit_cost) return Promise.resolve(errors.sku_cost);
      return send({ sku_cost: paise });
    },
    size: (typed: string) => {
      const size = figureOrNone(typed);
      return isSize(size) ? send({ sku_size: size }) : Promise.resolve(copy.wholeSize);
    },
    figure: (field: Level | "shelf_life_days") => (typed: string) => {
      const figure = figureOrNone(typed);
      if (figure === undefined) return Promise.resolve(errors[field]);
      return send({ [field]: figure });
    },
  };
}

const levelShown = (level: number | null, unit: string) => (level === null ? <NoValue /> : amountOf(level, unit));

/** What one SKU is and holds, in which unit: a hair system or a tool is one piece, so its record has none of these. */
function SkuRows({ consumable, mayChange, save }: Pick<Props, "consumable"> & { mayChange: boolean; save: Save }) {
  return (
    <>
      <ValueRow
        kind="words"
        label={rows.sku}
        value={consumable.sku}
        maxLength={20}
        mayChange={mayChange}
        save={(typed) => save.send({ sku: typed.trim() })}
      />
      <ValueRow
        kind="figure"
        label={rows.size}
        value={consumable.sku_size}
        shown={amountOf(consumable.sku_size, consumable.unit)}
        unit={pluralOf(consumable.unit)}
        mayChange={mayChange}
        save={save.size}
      />
      <ValueRow
        kind="words"
        label={rows.unit}
        value={consumable.unit}
        maxLength={20}
        mayChange={mayChange}
        save={(typed) => save.send({ unit: typed.trim() })}
        // The SKU's own word follows its unit.
        undo={() => () => save.send({ unit: consumable.unit, sku: consumable.sku })}
      />
    </>
  );
}

/** The levels each kind of place is low at, and its shelf life: a tool has neither. */
function StockRows({ consumable, mayChange, save }: Pick<Props, "consumable"> & { mayChange: boolean; save: Save }) {
  const levels: readonly (readonly [Level, string])[] = [
    ["reorder_kit", rows.kit],
    ["reorder_store", rows.store],
    ["reorder_central", rows.central],
  ];
  return (
    <>
      {levels.map(([field, label]) => (
        <ValueRow
          kind="figure"
          key={field}
          label={label}
          value={consumable[field]}
          shown={levelShown(consumable[field], consumable.unit)}
          unit={pluralOf(consumable.unit)}
          mayChange={mayChange}
          save={save.figure(field)}
        />
      ))}
      <ValueRow
        kind="figure"
        label={rows.shelf}
        value={consumable.shelf_life_days}
        shown={copy.shelfLife(consumable.shelf_life_days)}
        unit={copy.days}
        mayChange={mayChange}
        save={save.figure("shelf_life_days")}
      />
    </>
  );
}

export function ConsumableRecord(props: Props & { readonly onDeleted: (consumables: Consumables) => void }) {
  const { consumable } = props;
  const access = useAccess();
  const mayChange = access.mayCall("POST /api/consumables/{code}");
  const save = useSave(props);
  const deleteErrors = consumable.retired_from === null ? copy.errors : { ...copy.errors, ...RETIRED_ITEM_KEPT };
  return (
    <>
      <div className={form.record}>
        <ValueRow
          kind="words"
          label={rows.name}
          value={consumable.name}
          maxLength={60}
          mayChange={mayChange}
          save={(typed) => save.send({ name: typed.trim() })}
        />
        {consumable.hair_system === null && !consumable.tool && (
          <SkuRows consumable={consumable} mayChange={mayChange} save={save} />
        )}
        <ValueRow kind="money" label={rows.cost} paise={consumable.sku_cost} mayChange={mayChange} save={save.cost} />
        {!consumable.tool && <StockRows consumable={consumable} mayChange={mayChange} save={save} />}
        <Fact term={rows.status} details={stateWords(consumable)} />
      </div>
      <div className={form.recordFoot}>
        {consumable.retired_from === null && access.mayCall("POST /api/consumables/{code}/retire") && (
          <Retiring consumable={consumable} today={props.consumables.today} onSaved={props.onSaved} />
        )}
        {consumable.retired_from !== null && access.mayCall("POST /api/consumables/{code}/restore") && (
          <Restoring consumable={consumable} onSaved={props.onSaved} />
        )}
        {access.mayCall("POST /api/consumables/{code}/delete") && (
          <DeleteAction
            act="item.delete"
            // Anew once retired or restored: what an earlier delete was refused with no longer holds.
            key={consumable.retired_from}
            name={consumable.name}
            send={() => itemsApi.deleteConsumable(consumable.code)}
            refusal={(code) => errorText(deleteErrors, { code })}
            onDeleted={props.onDeleted}
          />
        )}
      </div>
    </>
  );
}
