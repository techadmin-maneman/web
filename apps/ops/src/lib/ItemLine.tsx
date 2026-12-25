// A line of what is ordered or sent: an item, how many of its SKUs, with what to know of it beneath the box, and the
// line's removal (../purchasing/DraftOrder.tsx, ../kit-templates/SendItems.tsx).

import { VERBS } from "@maneman/brand/action-icons";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { IconButton } from "@maneman/ui/IconButton";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { DrawerChanged } from "@maneman/ui/hold-open";
import { useContext, type ReactNode } from "react";
import { notWhole } from "./whole.ts";
import styles from "./item-line.module.css";

export function ItemLine(props: {
  readonly words: { readonly item: string; readonly remove: string };
  /** The items to choose among, by code and name, this line's own with them. */
  readonly items: readonly (readonly [code: string, name: string])[];
  readonly code: string;
  readonly onCode: (code: string) => void;
  /** Just added, so the keyboard goes to it. */
  readonly autoFocus?: boolean;
  /** The quantity's label: "Quantity (bottles)". */
  readonly label: string;
  readonly hint: string | undefined;
  /** What is wrong with the quantity beyond its not being a figure. */
  readonly error?: string | null;
  readonly maxLength: number;
  readonly quantity: string;
  readonly onQuantity: (quantity: string) => void;
  readonly removeLabel: string;
  readonly onRemove: () => void;
  /** A question of the whole line, beneath it. */
  readonly children?: ReactNode;
}) {
  const changed = useContext(DrawerChanged);
  return (
    <div className={classes(form.fields, styles.line)}>
      <Field label={props.words.item} className={form.field}>
        {(control) => (
          <Select
            {...control}
            width="choice"
            autoFocus={props.autoFocus}
            value={props.code}
            onChange={(event) => {
              props.onCode(event.target.value);
            }}
          >
            {props.items.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className={styles.quantity}>
        <Field
          label={props.label}
          hint={props.hint}
          className={form.field}
          error={notWhole(props.quantity) ?? props.error ?? null}
        >
          {(control) => (
            <TextInput
              {...control}
              width="figure"
              inputMode="numeric"
              maxLength={props.maxLength}
              value={props.quantity}
              onChange={(event) => {
                props.onQuantity(event.target.value);
              }}
            />
          )}
        </Field>
        <span className={styles.remove}>
          <IconButton
            size="small"
            d={VERBS.delete}
            label={props.removeLabel}
            onClick={() => {
              changed();
              props.onRemove();
            }}
          />
        </span>
      </div>
      {props.children}
    </div>
  );
}
