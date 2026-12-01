// A new hair system in a package (docs/decisions/0211-packages.md), added in a drawer of its own in the package's
// place, as the 22 November prototype draws it: its spec, two boxes to a row, its price from today for a person who may
// set prices, and what one costs us. Added, it stays added: a price refused after is said beneath the package's list
// (./HairSystems.tsx), and set again from its row.

import { SubmitButton } from "@maneman/ui/SubmitButton";
import { classes } from "@maneman/ui/classes";
import { FormActions } from "@maneman/ui/FormActions";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, NumberInput, Select } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { DENSITIES } from "@maneman/web-kit/hair-profile";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { pricesApi } from "../prices/index.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { packagesCopy } from "../content/packages.ts";
import { packagesApi } from "./packages-api.ts";
import styles from "./packages.module.css";

const copy = packagesCopy.hairSystems;
const errors = packagesCopy.errors;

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

/** The GST a first price carries, as every price in the book does. */
const FIRST_GST = 18;

function Figure(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Rupees take an amount's box; inches and percentages a figure's. */
  readonly amount?: boolean;
}) {
  return (
    <Field label={props.label} className={form.field}>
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
      <Figure label={copy.width} value={draft.width} onChange={edit("width")} />
      <Figure label={copy.length} value={draft.length} onChange={edit("length")} />
      <Choice
        label={copy.colour}
        value={draft.colour}
        options={COLOURS.map((each) => [each, `#${each}`] as const)}
        onChange={edit("colour")}
      />
      <Figure label={copy.grey} value={draft.grey} onChange={edit("grey")} />
      <Choice
        label={copy.density}
        value={draft.density}
        options={DENSITIES.map((each) => [String(each), `${String(each)}%`] as const)}
        onChange={edit("density")}
      />
      {mayPrice && <Figure label={copy.price} value={draft.price} onChange={edit("price")} amount />}
      <Figure label={copy.cost} value={draft.cost} onChange={edit("cost")} amount />
    </div>
  );
}

/** Whole rupees, one or more: a price, which a blank or "29,800" is not. */
const WHOLE_RUPEES = /^[1-9]\d*$/;

/**
 * A new hair system in this package: its spec, its price from today for a person who may set prices, and what one costs
 * us. Added, it stays added: a price refused after is said beside the list, and set again from its row.
 */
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
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const edit = (field: keyof Draft) => (value: string) => {
    setDraft({ ...draft, [field]: value });
  };
  const add = () =>
    once(async () => {
      if (props.mayPrice && !WHOLE_RUPEES.test(draft.price.trim())) {
        setRefused(copy.priceNeeded);
        return;
      }
      const answer = await packagesApi.addHairSystem({
        product: props.product,
        base_width_in: Number(draft.width),
        base_length_in: Number(draft.length),
        colour: COLOURS.find((each) => each === draft.colour) ?? "1B",
        grey_percent: Number(draft.grey),
        density_percent: DENSITIES.find((each) => String(each) === draft.density) ?? 100,
        unit_cost: paiseFromRupees(draft.cost),
      });
      if (!answer.ok) {
        setRefused(errorText(errors, answer));
        return;
      }
      if (!props.mayPrice) {
        await props.onAdded(null);
        return;
      }
      const priced = await pricesApi.setPrice({
        item: "hair_system",
        tier: answer.body.code,
        amount: paiseFromRupees(draft.price.trim()),
        gst_percent: FIRST_GST,
        valid_from: props.today,
      });
      await props.onAdded(priced.ok ? null : copy.unpriced(errorText(packagesCopy.errors, priced)));
    });
  return (
    <form
      noValidate
      aria-label={copy.addTitle}
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <HairSystemBoxes draft={draft} edit={edit} mayPrice={props.mayPrice} />
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.plus} busy={busy}>
          {copy.create}
        </SubmitButton>
        <CancelButton onClick={props.onCancel} />
      </FormActions>
      {refused !== null && <Refusal said={refused} />}
    </form>
  );
}
