// A new hair system in a package (docs/decisions/0211-packages.md), in a drawer of its own in the package's place, as
// the 22 November prototype draws it: its spec two boxes to a row, its price from today for a person who may set one,
// its cost; refused on the box at fault, as Add a package is. Added, it stays added: a price refused after is said
// beneath the package's list (./HairSystems.tsx), and set again from its row.

import { AddForm } from "@maneman/ui/AddForm";
import { classes } from "@maneman/ui/classes";
import { Field, NumberInput, Select } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { percentTyped } from "@maneman/web-kit/figures";
import { DENSITIES, greyBox } from "@maneman/web-kit/hair-profile";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { usualGst } from "@rules/policy/usual-gst.ts";
import { useState } from "react";
import { pricesApi } from "../prices/index.ts";
import { packagesCopy } from "../content/packages.ts";
import { packagesApi } from "./packages-api.ts";
import styles from "./packages.module.css";

const copy = packagesCopy.hairSystems;

/** The API's refusals, and the price this form refuses before anything is sent. */
const ERRORS = { ...packagesCopy.errors, price: copy.priceNeeded };

/** The suppliers' colour codes, as the hair profile takes them. */
const COLOURS = ["1", "1B", "2", "3", "4", "5", "6", "7", "8"] as const;

interface Draft {
  readonly width: string;
  readonly length: string;
  readonly colour: string;
  readonly grey: string;
  readonly density: string;
  readonly price: string;
  readonly cost: string;
}

const BLANK: Draft = { width: "", length: "", colour: "1B", grey: "0", density: "100", price: "", cost: "" };

/** Whole rupees, one or more: a price, which a blank or "29,800" is not. */
const WHOLE_RUPEES = /^[1-9]\d*$/;

/** A box of figures, named as the API refuses it. */
function Figure(props: {
  readonly label: string;
  readonly box: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Rupees take an amount's box; inches and percentages a figure's. */
  readonly amount?: boolean;
  /** What the box reads and how it is typed in, where it has a way of its own: the grey's. */
  readonly own?: ReturnType<typeof greyBox>;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(control) => (
        <NumberInput
          {...control}
          width={props.amount === true ? "amount" : "figure"}
          type="text"
          inputMode="decimal"
          maxLength={10}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
          {...props.own}
        />
      )}
    </Field>
  );
}

function Choice(props: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly (readonly [string, string])[];
  readonly onChange: (value: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          {props.options.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** A new hair system's boxes: its spec, its price where this person may set one, and what one costs us. */
function HairSystemBoxes({
  draft,
  edit,
  mayPrice,
}: {
  readonly draft: Draft;
  readonly edit: (field: keyof Draft) => (value: string) => void;
  readonly mayPrice: boolean;
}) {
  return (
    <div className={classes(form.fields, styles.pairs)}>
      <Figure label={copy.length} box="base_length_in" value={draft.length} onChange={edit("length")} />
      <Figure label={copy.width} box="base_width_in" value={draft.width} onChange={edit("width")} />
      <Choice
        label={copy.colour}
        value={draft.colour}
        options={COLOURS.map((each) => [each, `#${each}`] as const)}
        onChange={edit("colour")}
      />
      <Figure
        label={copy.grey}
        box="grey_percent"
        value={draft.grey}
        own={greyBox(draft.grey, edit("grey"))}
        onChange={edit("grey")}
      />
      <Choice
        label={copy.density}
        value={draft.density}
        options={DENSITIES.map((each) => [String(each), percentTyped(each)] as const)}
        onChange={edit("density")}
      />
      {mayPrice && <Figure label={copy.price} box="price" value={draft.price} onChange={edit("price")} amount />}
      <Figure label={copy.cost} box="unit_cost" value={draft.cost} onChange={edit("cost")} amount />
    </div>
  );
}

/** Adds the hair system, then its price from today where this person may set one; why that price was refused, or null. */
async function addHairSystem(draft: Draft, place: { product: string; today: string; mayPrice: boolean }) {
  if (place.mayPrice && !WHOLE_RUPEES.test(draft.price.trim())) {
    return { ok: false as const, code: "invalid_request", fields: ["price"] };
  }
  const answer = await packagesApi.addHairSystem({
    product: place.product,
    base_width_in: Number(draft.width),
    base_length_in: Number(draft.length),
    colour: COLOURS.find((each) => each === draft.colour) ?? "1B",
    grey_percent: Number(draft.grey),
    density_percent: DENSITIES.find((each) => String(each) === draft.density) ?? 100,
    unit_cost: paiseFromRupees(draft.cost),
  });
  if (!answer.ok) return answer;
  if (!place.mayPrice) return { ok: true as const, body: { unpriced: null } };
  const priced = await pricesApi.setPrice({
    item: "hair_system",
    tier: answer.body.code,
    amount: paiseFromRupees(draft.price.trim()),
    gst_percent: usualGst("hair_system"),
    valid_from: place.today,
  });
  return {
    ok: true as const,
    body: { unpriced: priced.ok ? null : copy.unpriced(errorText(packagesCopy.errors, priced)) },
  };
}

export function AddHairSystem(props: {
  readonly product: string;
  /** India's date today, from which its price is charged. */
  readonly today: string;
  /** Whether this person may set a price; else the hair system is added unpriced, as before. */
  readonly mayPrice: boolean;
  /** Called once it is added, with why its price was refused, or null. */
  readonly onAdded: (unpriced: string | null) => Promise<void>;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(BLANK);
  const edit = (field: keyof Draft) => (value: string) => {
    setDraft({ ...draft, [field]: value });
  };
  return (
    <AddForm
      title={copy.addTitle}
      words={{ add: copy.create }}
      errors={ERRORS}
      boxes={["base_length_in", "base_width_in", "grey_percent", "price", "unit_cost"]}
      send={() => addHairSystem(draft, props)}
      onAdded={(added) => props.onAdded(added.unpriced)}
      onCancel={props.onCancel}
    >
      <HairSystemBoxes draft={draft} edit={edit} mayPrice={props.mayPrice} />
    </AddForm>
  );
}
