// A box of a flow's drawers that offers a few choices, each by its key and its words.

import { Select, type FieldControl } from "@maneman/ui/Field";
import { editing as words } from "../content/flow-drawers.ts";

export function KeySelect(props: {
  readonly control: FieldControl | { readonly "aria-label": string };
  /** The key chosen; empty until one is. */
  readonly value: string;
  readonly choices: readonly (readonly [key: string, words: string])[];
  readonly onChange: (key: string) => void;
  /** Out of use, while what it was chosen for is on its way. */
  readonly disabled?: boolean;
}) {
  const { control, value, choices, onChange, disabled } = props;
  return (
    <Select
      {...control}
      width="area"
      value={value}
      disabled={disabled}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      {value === "" && <option value="">{words.choose}</option>}
      {choices.map(([key, said]) => (
        <option key={key} value={key}>
          {said}
        </option>
      ))}
    </Select>
  );
}
