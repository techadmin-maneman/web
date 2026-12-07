// Adding a consumable: its name, SKU, what one holds in which unit, what one costs, the levels each kind of place is
// low at, and its shelf life (docs/decisions/0372-skus-and-supplier-gst.md, 0157-lots-and-expiry.md); or a tool, by its
// name and cost. Every box holds text, so an empty level is no level, never a nought. Each changes in its record.

import { Field, TextInput } from "@maneman/ui/Field";
import { paiseFromRupees, rupees } from "@maneman/web-kit/money";
import { useState } from "react";
import { type Consumables } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { figureOrNone } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import { settings } from "../content/settings.ts";
import { CONSUMABLE_BOUNDS } from "@rules/config/consumables.ts";
import { itemsApi } from "./items-api.ts";

const copy = settings.consumables;
const formWords = copy.form;

interface Draft {
  readonly name: string;
  readonly sku: string;
  readonly size: string;
  readonly unit: string;
  readonly cost: string;
  readonly kit: string;
  readonly store: string;
  readonly central: string;
  readonly shelf: string;
}

const BLANK: Draft = { name: "", sku: "", size: "", unit: "", cost: "", kit: "", store: "", central: "", shelf: "" };

/** A box of the form, by the field it fills and the name the API refuses it by. */
function ConsumableEntry(props: {
  readonly label: string;
  readonly box: string;
  readonly value: string;
  readonly maxLength: number;
  readonly width: "area" | "figure" | "amount";
  readonly numeric?: boolean;
  readonly onChange: (text: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(control) => (
        <TextInput
          {...control}
          width={props.width}
          inputMode={props.numeric === true ? "decimal" : undefined}
          maxLength={props.maxLength}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

const FIGURE_BOX = { width: "figure", numeric: true, maxLength: 6 } as const;

/** What it is, what one holds and what one costs, each field with its box. */
const NAMED = [
  ["name", { box: "name", width: "area", maxLength: 60 }],
  ["sku", { box: "sku", width: "area", maxLength: 20 }],
  ["size", { box: "sku_size", ...FIGURE_BOX }],
  ["unit", { box: "unit", width: "figure", maxLength: 20 }],
  ["cost", { box: "sku_cost", width: "amount", numeric: true, maxLength: 10 }],
] as const;

const LEVELS = [
  ["kit", "reorder_kit"],
  ["store", "reorder_store"],
  ["central", "reorder_central"],
] as const;

const FIGURES = [...LEVELS, ["shelf", "shelf_life_days"]] as const;

/** Whether a figure typed is a size the API takes. */
export const isSize = (size: number | null | undefined): size is number =>
  typeof size === "number" && size >= 1 && size <= CONSUMABLE_BOUNDS.maxSkuSize;

/** The box whose figure is not one the API takes; null where every one is. */
function unwhole(draft: Draft): string | null {
  if (!isSize(figureOrNone(draft.size))) return "sku_size";
  return FIGURES.find(([field]) => figureOrNone(draft[field]) === undefined)?.[1] ?? null;
}

interface Props {
  readonly maxUnitCost: number;
  readonly onAdded: (consumables: Consumables) => void;
  readonly onCancel: () => void;
}

/** A tool's two boxes: it is bought by the piece, each labelled, and is low at no level. */
const TOOL = NAMED.filter(([field]) => field === "name" || field === "cost");

export function AddTool(props: Props) {
  const [draft, setDraft] = useState<Draft>(BLANK);
  return (
    <AddForm
      title={formWords.addTool}
      words={formWords}
      errors={{ ...copy.errors, sku_cost: copy.costUpTo(rupees(props.maxUnitCost)) }}
      boxes={["name", "sku_cost"]}
      send={() =>
        itemsApi.addConsumable({ name: draft.name.trim(), tool: true, sku_cost: paiseFromRupees(draft.cost) })
      }
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        {TOOL.map(([field, entry]) => (
          <ConsumableEntry
            key={field}
            label={formWords[field]}
            {...entry}
            value={draft[field]}
            onChange={(text) => {
              setDraft({ ...draft, [field]: text });
            }}
          />
        ))}
      </div>
    </AddForm>
  );
}

export function AddConsumable(props: Props) {
  const [draft, setDraft] = useState<Draft>(BLANK);
  const edit = (field: keyof Draft) => (text: string) => {
    setDraft({ ...draft, [field]: text });
  };
  const figure = (text: string) => figureOrNone(text) ?? null;
  const refused = unwhole(draft);
  return (
    <AddForm
      title={formWords.addTitle}
      words={formWords}
      errors={{ ...copy.errors, sku_size: copy.wholeSize, sku_cost: copy.costUpTo(rupees(props.maxUnitCost)) }}
      boxes={["name", "sku", "sku_size", "unit", "sku_cost", ...FIGURES.map(([, box]) => box)]}
      send={() =>
        refused !== null
          ? Promise.resolve({ ok: false as const, code: "invalid_request", fields: [refused] })
          : itemsApi.addConsumable({
              name: draft.name.trim(),
              sku: draft.sku.trim(),
              sku_size: Number(draft.size),
              unit: draft.unit.trim(),
              sku_cost: paiseFromRupees(draft.cost),
              reorder_kit: figure(draft.kit),
              reorder_store: figure(draft.store),
              reorder_central: figure(draft.central),
              shelf_life_days: figure(draft.shelf),
            })
      }
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        {NAMED.map(([field, entry]) => (
          <ConsumableEntry
            key={field}
            label={formWords[field]}
            {...entry}
            value={draft[field]}
            onChange={edit(field)}
          />
        ))}
      </div>
      <div className={form.fields}>
        {LEVELS.map(([field, box]) => (
          <ConsumableEntry
            key={field}
            label={formWords[field](draft.unit.trim())}
            box={box}
            {...FIGURE_BOX}
            value={draft[field]}
            onChange={edit(field)}
          />
        ))}
        <ConsumableEntry
          label={formWords.shelf}
          box="shelf_life_days"
          {...FIGURE_BOX}
          value={draft.shelf}
          onChange={edit("shelf")}
        />
      </div>
    </AddForm>
  );
}
