// A search box: a magnifier at its start, its label read and not shown, its words the label's own until typed in. Once
// typed in, a cross clears it, and Escape does; an empty box leaves Escape to the drawer it stands in.

import { GLYPHS } from "@maneman/brand/icons";
import type { Ref } from "react";
import { Field, TextInput } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { Spinner } from "./Spinner.tsx";
import { classes } from "./classes.ts";
import styles from "./search-input.module.css";
import { tables } from "./words.ts";

export function SearchInput({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  finding = false,
  className,
  ref,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Shown in the empty box; the label without one. */
  readonly placeholder?: string;
  readonly maxLength?: number;
  /** While what was typed is looked up: a spinner in the magnifier's place. */
  readonly finding?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  return (
    <Field label={label} labelHidden className={classes(styles.search, className)}>
      {(control) => (
        <TextInput
          {...control}
          ref={ref}
          type="search"
          icon={finding ? <Spinner size="sm" atOnce /> : <Icon d={GLYPHS.search} size="sm" />}
          clearable={`${tables.clear} ${label}`}
          value={value}
          placeholder={placeholder ?? label}
          maxLength={maxLength}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || value === "") return;
            event.preventDefault();
            event.stopPropagation();
            onChange("");
          }}
          onChange={(event) => {
            onChange(event.currentTarget.value);
          }}
        />
      )}
    </Field>
  );
}
