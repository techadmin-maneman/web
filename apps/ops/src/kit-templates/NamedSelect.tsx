// One of the few places, or templates, to choose among by name.

import { Field, Select } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";

export function NamedSelect(props: {
  readonly label: string;
  readonly from: readonly { readonly id: string; readonly name: string }[];
  readonly value: string;
  readonly error?: string | null;
  readonly autoFocus?: boolean | undefined;
  readonly onChange: (id: string) => void;
}) {
  return (
    <Field label={props.label} className={form.field} error={props.error}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          autoFocus={props.autoFocus}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          {props.from.map((each) => (
            <option key={each.id} value={each.id}>
              {each.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
