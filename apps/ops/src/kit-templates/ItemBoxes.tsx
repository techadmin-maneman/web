// A kit's items as figures to fill, its tools apart from its consumables: in a template's form, and in what is sent.

import { Field, Fieldset, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { kits as copy } from "../content/kits.ts";
import type { KitItem } from "./kits-api.ts";

const words = copy.templates;

export interface ItemBox {
  readonly item: KitItem;
  readonly value: string;
  readonly hint?: string | undefined;
  readonly error?: string | null | undefined;
}

export function ItemBoxes(props: {
  readonly boxes: readonly ItemBox[];
  /** What the first box says where none has a figure and one is needed. */
  readonly empty?: string | null;
  readonly onChange: (code: string, typed: string) => void;
}) {
  const first = props.boxes.find((box) => box.item.tool) ?? props.boxes[0];
  return ([true, false] as const).map((tool) => {
    const boxes = props.boxes.filter((box) => box.item.tool === tool);
    if (boxes.length === 0) return null;
    return (
      <Fieldset
        key={String(tool)}
        legend={tool ? words.tools : words.consumables}
        legendLook="title"
        className={form.group}
      >
        <div className={form.fields}>
          {boxes.map(({ item, value, hint, error }) => (
            <Field
              key={item.code}
              label={tool ? item.name : words.box(item.name, item.sku)}
              hint={hint}
              error={error ?? (item.code === first?.item.code ? props.empty : null)}
              className={form.field}
            >
              {(control) => (
                <TextInput
                  {...control}
                  width="figure"
                  inputMode="numeric"
                  maxLength={3}
                  value={value}
                  onChange={(event) => {
                    props.onChange(item.code, event.target.value);
                  }}
                />
              )}
            </Field>
          ))}
        </div>
      </Fieldset>
    );
  });
}
