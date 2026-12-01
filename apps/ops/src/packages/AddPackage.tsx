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

/** The packages' refusals, a new package's price said with its own floor. */
const ERRORS = { ...copy.errors, amount: copy.newPackage.priceNeeded };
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

/** The bounds the list carries, which a new package's boxes keep to before anything is made. */
export type PackageBounds = Pick<
  Packages,
  "min_every_days" | "max_every_days" | "min_after_months" | "max_after_months" | "max_amount"
>;

/** Whether typed is a whole number from low to high. */
const within = (typed: string, low: number, high: number) =>
  WHOLE.test(typed.trim()) && Number(typed) >= low && Number(typed) <= high;

/** The boxes a draft refuses before anything is made, each by the name the API refuses it by. */
function refusedBoxes(draft: Draft, bounds: PackageBounds): string[] {
  const priced = WHOLE_RUPEES.test(draft.price.trim()) && paiseFromRupees(draft.price.trim()) <= bounds.max_amount;
  return [
    ...(draft.name.trim() === "" ? ["name"] : []),
    ...(priced ? [] : ["amount"]),
    ...(within(draft.every, bounds.min_every_days, bounds.max_every_days) ? [] : ["service_every_days"]),
    ...(within(draft.after, bounds.min_after_months, bounds.max_after_months) ? [] : ["replace_after_months"]),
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
  // Each write refused is said, in turn; every package is read again, so its record shows the price just set.
  const said = [changed, priced].flatMap((answer) => (answer.ok ? [] : [errorText(ERRORS, answer)]));
  const now = await packagesApi.packages();
  const body: AddedPackage = {
    packages: now.ok ? now.body : added.body,
    code,
    said: said.length === 0 ? null : copy.addedWithout(said.join(" ")),
  };
  return { ok: true as const, body };
}

export function AddPackage(props: {
  /** India's date today, from which its visit's price is charged. */
  readonly today: string;
  readonly bounds: PackageBounds;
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
      errors={ERRORS}
      boxes={["name", "amount", "service_every_days", "replace_after_months"]}
      send={() => {
        const refused = refusedBoxes(draft, props.bounds);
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
