// A new package (docs/decisions/0211-packages.md), added last, in a drawer of its own as the 22 November prototype
// draws it: its name, its service visit's price from today at 18% GST, how often that visit is due, and when its
// replacement is. Added, it stays added: a setting refused after is said at the top of its record, which opens.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, NumberInput, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { classes } from "@maneman/ui/classes";
import { paiseFromRupees } from "@maneman/web-kit/money";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { packagesCopy as copy } from "../content/packages.ts";
import { pricesApi } from "../prices/index.ts";
import { packagesApi, type Packages } from "./packages-api.ts";
import styles from "./packages.module.css";

/** Whole rupees, one or more. */
const WHOLE_RUPEES = /^[1-9]\d*$/;
const WHOLE = /^\d+$/;

/** The GST a first price carries, as every price in the book does. */
const FIRST_GST = 18;

/** As the prototype opens them: a visit a month, a replacement every six. */
const BLANK = { name: "", price: "", every: "30", after: "6" };

type Draft = typeof BLANK;

/** What was added: every package as it now stands, the new one's code, and why a setting after its name was refused. */
export interface AddedPackage {
  readonly packages: Packages;
  readonly code: string;
  readonly said: string | null;
}

/** The boxes a draft refuses before anything is sent, each by the name the API refuses it by. */
function refusedBoxes(draft: Draft): string[] {
  return [
    ...(draft.name.trim() === "" ? ["name"] : []),
    ...(WHOLE_RUPEES.test(draft.price.trim()) ? [] : ["amount"]),
    ...(WHOLE.test(draft.every.trim()) ? [] : ["service_every_days"]),
    ...(WHOLE.test(draft.after.trim()) ? [] : ["replace_after_months"]),
  ];
}

/** Adds the package, then sets its visit's due day, its replacement's and its visit's price, each in turn. */
async function addPackage(draft: Draft, today: string) {
  const name = draft.name.trim();
  const added = await packagesApi.add(name);
  if (!added.ok) return added;
  const code = added.body.packages.find((each) => each.name === name)?.code ?? "";
  const changed = await packagesApi.change(code, {
    service_every_days: Number(draft.every),
    replace_after_months: Number(draft.after),
  });
  const priced = await pricesApi.setPrice({
    item: "service",
    tier: code,
    amount: paiseFromRupees(draft.price.trim()),
    gst_percent: FIRST_GST,
    valid_from: today,
  });
  let refused: Parameters<typeof errorText>[1] | null = null;
  if (!changed.ok) refused = changed;
  else if (!priced.ok) refused = priced;
  const body: AddedPackage = {
    packages: changed.ok ? changed.body : added.body,
    code,
    said: refused === null ? null : copy.addedWithout(errorText(copy.errors, refused)),
  };
  return { ok: true as const, body };
}

export function AddPackage(props: {
  /** India's date today, from which its visit's price is charged. */
  readonly today: string;
  readonly onAdded: (added: AddedPackage) => void;
  readonly onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(BLANK);
  const edit = (field: keyof Draft) => (event: { target: { value: string } }) => {
    setDraft({ ...draft, [field]: event.target.value });
  };
  return (
    <AddForm
      title={copy.add}
      words={{ add: copy.create }}
      errors={copy.errors}
      boxes={["name", "amount", "service_every_days", "replace_after_months"]}
      send={() => {
        const refused = refusedBoxes(draft);
        if (refused.length > 0)
          return Promise.resolve({ ok: false as const, code: "invalid_request", fields: refused });
        return addPackage(draft, props.today);
      }}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.name} className={form.field} box="name">
          {(control) => (
            <TextInput {...control} width="area" maxLength={46} value={draft.name} autoFocus onChange={edit("name")} />
          )}
        </Field>
      </div>
      <div className={classes(form.fields, styles.pairs)}>
        <Field label={copy.newPackage.price} className={form.field} box="amount">
          {(control) => (
            <NumberInput
              {...control}
              width="amount"
              type="text"
              inputMode="numeric"
              value={draft.price}
              onChange={edit("price")}
            />
          )}
        </Field>
        <Field label={copy.newPackage.every} className={form.field} box="service_every_days">
          {(control) => (
            <NumberInput
              {...control}
              width="figure"
              type="text"
              inputMode="numeric"
              value={draft.every}
              onChange={edit("every")}
            />
          )}
        </Field>
        <Field label={copy.newPackage.after} className={form.field} box="replace_after_months">
          {(control) => (
            <NumberInput
              {...control}
              width="figure"
              type="text"
              inputMode="numeric"
              value={draft.after}
              onChange={edit("after")}
            />
          )}
        </Field>
      </div>
    </AddForm>
  );
}
