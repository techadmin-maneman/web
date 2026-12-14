// One of a list's filters, a pill of its choices with "all" first: what it narrows goes as that one is chosen again.

import { SelectField } from "@maneman/ui/FieldRows";

export function Pick(props: {
  readonly label: string;
  /** Its first choice, which narrows nothing: "All cities". */
  readonly all: string;
  readonly value: string | undefined;
  readonly choices: readonly (readonly [string, string])[];
  readonly onPick: (value: string | undefined) => void;
}) {
  const { value, choices } = props;
  // One from the address that is not offered, or not yet, is shown as it is.
  const kept = value === undefined || choices.some(([each]) => each === value) ? [] : [[value, value] as const];
  return (
    <SelectField
      pill
      label={props.label}
      value={value ?? ""}
      choices={[["", props.all], ...kept, ...choices]}
      onChange={(chosen) => {
        props.onPick(chosen === "" ? undefined : chosen);
      }}
    />
  );
}

/** A query with what is asked changed in it, from its first page; what is undefined is left out. */
export function narrowedBy<Query extends { readonly cursor?: string | undefined }>(
  query: Query,
  asked: { readonly [Name in keyof Query]?: Query[Name] | undefined },
): Query {
  const { cursor: _, ...first } = query;
  return Object.fromEntries(
    Object.entries({ ...first, ...asked }).filter(([, value]) => value !== undefined),
  ) as unknown as Query;
}
