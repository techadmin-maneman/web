// Adding tools by hand: those bought before, or without an order. Each is given its own label, at the warehouse.

import { AddForm } from "@maneman/ui/AddForm";
import { DateInput, Field, Select, TextInput } from "@maneman/ui/Field";
import { figureOrNone } from "@maneman/ui/RecordRows";
import form from "@maneman/ui/forms.module.css";
import { paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { useState } from "react";
import { tools as copy } from "../content/tools.ts";
import { toolsApi, type Tools } from "./tools-api.ts";

const words = copy.add;

/** Rupees to the paisa, as typed: "12", "12.5", "12.50". */
const RUPEES = /^\d{1,7}(?:\.\d{1,2})?$/;

type Item = Tools["items"][number];

function ItemSelect(props: {
  readonly items: readonly Item[];
  readonly code: string;
  readonly onItem: (item: Item) => void;
}) {
  return (
    <Field label={words.tool} className={form.field} box="consumable_code">
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.code}
          onChange={(event) => {
            const chosen = props.items.find((item) => item.code === event.target.value);
            if (chosen !== undefined) props.onItem(chosen);
          }}
        >
          {props.items.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** The first box that cannot be sent as it stands. */
function refusedBox(
  typed: { readonly quantity: number; readonly cost: string; readonly bought: string },
  { max_added: most, max_cost: mostCost }: Tools,
): string | null {
  if (typed.quantity < 1 || typed.quantity > most) return "quantity";
  if (!RUPEES.test(typed.cost.trim()) || paiseFromRupees(typed.cost) > mostCost) return "cost";
  return typed.bought === "" ? "bought_on" : null;
}

export function AddTools(props: {
  readonly tools: Tools;
  readonly onAdded: (tools: Tools, count: number) => void;
  readonly onCancel: () => void;
}) {
  const { items, max_added: most, max_cost: mostCost, today } = props.tools;
  const [code, setCode] = useState(items[0]?.code ?? "");
  const [count, setCount] = useState("1");
  const [cost, setCost] = useState(rupeesTyped(items[0]?.cost ?? 0));
  const [bought, setBought] = useState(today);
  const quantity = figureOrNone(count) ?? 0;
  const choose = (item: Item) => {
    setCode(item.code);
    setCost(rupeesTyped(item.cost ?? 0));
  };
  const send = () => {
    const box = refusedBox({ quantity, cost, bought }, props.tools);
    if (box !== null) return Promise.resolve({ ok: false as const, code: "invalid_request", fields: [box] });
    return toolsApi.addTools({ consumable_code: code, quantity, cost: paiseFromRupees(cost), bought_on: bought });
  };
  return (
    <AddForm
      title={words.title}
      words={words}
      errors={{ ...copy.errors, quantity: copy.countUpTo(most), cost: copy.costUpTo(rupees(mostCost)) }}
      boxes={["consumable_code", "quantity", "cost", "bought_on"]}
      send={send}
      onAdded={(next) => {
        props.onAdded(next, quantity);
      }}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <ItemSelect items={items} code={code} onItem={choose} />
        <Field label={words.quantity} className={form.field} box="quantity">
          {(control) => (
            <TextInput
              {...control}
              width="figure"
              inputMode="numeric"
              maxLength={3}
              value={count}
              onChange={(event) => {
                setCount(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={words.cost} className={form.field} box="cost">
          {(control) => (
            <TextInput
              {...control}
              width="amount"
              inputMode="decimal"
              maxLength={10}
              value={cost}
              onChange={(event) => {
                setCost(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label={words.bought} className={form.field} box="bought_on">
          {(control) => (
            <DateInput
              {...control}
              width="date"
              max={today}
              value={bought}
              onChange={(event) => {
                setBought(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}
