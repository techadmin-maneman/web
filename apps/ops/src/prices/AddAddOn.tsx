// A new add-on (docs/decisions/0430-add-ons.md), in a drawer of its own from the page's head, laid out as a new
// package is (../packages/AddPackage.tsx): its name alone, its price, GST and length side by side, the visits it goes
// with, and what it takes from the kit. Added, it is offered at once, its first price from today.

import { AddForm } from "@maneman/ui/AddForm";
import { Checkbox, ChoiceGroup, Field, NumberInput, Select, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { ADD_ON_NAME_MAX, ADD_ON_VISITS, type AddOnVisit } from "@rules/policy/add-ons.ts";
import { ADD_ON_GST } from "@rules/config/gst.ts";
import { useState } from "react";
import type { ServiceCatalogue } from "../api.ts";
import { packagesCopy } from "../content/packages.ts";
import { settings } from "../content/settings.ts";
import { pricesApi } from "./prices-api.ts";
import styles from "./add-on-panels.module.css";

const copy = settings.services.addOns;
const ERRORS = { ...settings.services.errors, ...packagesCopy.errors, ...copy.errors };

/** Whole rupees, one or more. */
const WHOLE_RUPEES = /^[1-9]\d*$/;
const WHOLE = /^\d+$/;

interface Draft {
  readonly name: string;
  readonly price: string;
  readonly gst: string;
  readonly minutes: string;
  readonly goesWith: readonly AddOnVisit[];
  readonly consumable: string;
}

const BLANK: Draft = {
  name: "",
  price: "",
  gst: String(ADD_ON_GST.percent),
  minutes: "",
  goesWith: [],
  consumable: "",
};

/** The boxes a draft refuses before anything is sent, each by the name the API refuses it by. */
function refusedBoxes(draft: Draft, catalogue: ServiceCatalogue): string[] {
  const price = draft.price.trim();
  const minutes = Number(draft.minutes);
  const timed =
    WHOLE.test(draft.minutes.trim()) &&
    minutes >= catalogue.min_add_on_minutes &&
    minutes <= catalogue.max_add_on_minutes;
  const gst = draft.gst.trim();
  return [
    ...(draft.name.trim() === "" ? ["name"] : []),
    ...(WHOLE_RUPEES.test(price) && paiseFromRupees(price) <= catalogue.max_amount ? [] : ["amount"]),
    ...(WHOLE.test(gst) && Number(gst) <= catalogue.max_gst_percent ? [] : ["gst_percent"]),
    ...(timed ? [] : ["minutes"]),
    ...(draft.goesWith.length === 0 ? ["goes_with"] : []),
  ];
}

type Box = "name" | "price" | "gst" | "minutes" | "consumable";

/** A whole figure in a box named over it, as the API refuses it by `box`. */
function Figure(props: {
  readonly label: string;
  readonly box: string;
  readonly width: "amount" | "figure";
  readonly value: string;
  readonly onChange: (event: { target: { value: string } }) => void;
}) {
  return (
    <Field label={props.label} className={form.field} box={props.box}>
      {(control) => (
        <NumberInput
          {...control}
          width={props.width}
          type="text"
          inputMode="numeric"
          value={props.value}
          onChange={props.onChange}
        />
      )}
    </Field>
  );
}

/** Its name alone, then its figures side by side, the visits it goes with and what it takes from the kit. */
function AddOnBoxes(props: {
  readonly draft: Draft;
  readonly edit: (field: Box) => (event: { target: { value: string } }) => void;
  readonly tick: (kind: AddOnVisit) => void;
  readonly kit: ServiceCatalogue["kit"];
}) {
  return (
    <>
      <div className={form.fields}>
        <Field label={copy.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              width="area"
              maxLength={ADD_ON_NAME_MAX}
              value={props.draft.name}
              autoFocus
              onChange={props.edit("name")}
            />
          )}
        </Field>
      </div>
      <div className={classes(form.fields, styles.pairs)}>
        <Figure
          label={packagesCopy.price.amount}
          box="amount"
          width="amount"
          value={props.draft.price}
          onChange={props.edit("price")}
        />
        <Figure
          label={packagesCopy.price.gst}
          box="gst_percent"
          width="figure"
          value={props.draft.gst}
          onChange={props.edit("gst")}
        />
        <Figure
          label={copy.minutes}
          box="minutes"
          width="figure"
          value={props.draft.minutes}
          onChange={props.edit("minutes")}
        />
      </div>
      <div className={form.choices}>
        <ChoiceGroup legend={copy.rows.goesWith} box="goes_with">
          {ADD_ON_VISITS.map((kind) => (
            <Checkbox
              key={kind}
              label={copy.kindsOf[kind]}
              checked={props.draft.goesWith.includes(kind)}
              onChange={() => {
                props.tick(kind);
              }}
            />
          ))}
        </ChoiceGroup>
      </div>
      <div className={form.fields}>
        <Field label={copy.rows.kit} className={form.field} box="consumable">
          {(control) => (
            <Select {...control} value={props.draft.consumable} onChange={props.edit("consumable")}>
              <option value="">{copy.nothing}</option>
              {props.kit.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </>
  );
}

export function AddAddOn(props: {
  readonly catalogue: ServiceCatalogue;
  readonly onAdded: (catalogue: ServiceCatalogue) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(BLANK);
  const edit =
    (field: "name" | "price" | "gst" | "minutes" | "consumable") => (event: { target: { value: string } }) => {
      setDraft({ ...draft, [field]: event.target.value });
    };
  const tick = (kind: AddOnVisit) => {
    const ticked = draft.goesWith.includes(kind);
    setDraft({
      ...draft,
      goesWith: ADD_ON_VISITS.filter((each) => (each === kind ? !ticked : draft.goesWith.includes(each))),
    });
  };
  return (
    <AddForm
      title={copy.add}
      words={{ add: copy.create }}
      errors={ERRORS}
      boxes={["name", "amount", "gst_percent", "minutes", "goes_with", "consumable"]}
      send={() => {
        const refused = refusedBoxes(draft, props.catalogue);
        if (refused.length > 0)
          return Promise.resolve({ ok: false as const, code: "invalid_request", fields: refused });
        return pricesApi.addAddOn({
          name: draft.name.trim(),
          amount: paiseFromRupees(draft.price.trim()),
          gst_percent: Number(draft.gst),
          minutes: Number(draft.minutes),
          goes_with: [...draft.goesWith],
          consumable: draft.consumable === "" ? null : draft.consumable,
        });
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <AddOnBoxes draft={draft} edit={edit} tick={tick} kit={props.catalogue.kit} />
    </AddForm>
  );
}
