// An address's parts as labelled fields, in the order every form asks for them, each held to the API's longest and
// marked required where an address cannot do without it (@maneman/web-kit/address). The client app's form
// and the site's /book and invite pages draw it in one look, each in its own words; the building search, the
// save and what a refusal offers stay each form's own. The site compiles it with Preact (site/astro.config.ts), so it
// uses nothing Preact lacks: its fields listen with onInput, which React and Preact hear alike.

import { ADDRESS_FIELDS, type AddressField, type AddressPart } from "@maneman/web-kit/address";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { classes } from "./classes.ts";
import { Field, TextInput } from "./Field.tsx";
import { Button } from "./Button.tsx";
import { useEffect, useRef, type ReactNode } from "react";
import { strong, typeLook } from "./type.ts";
import styles from "./address-fields.module.css";

export interface AddressFieldsWords {
  readonly labels: Readonly<Record<AddressPart, string>>;
  /** A line beneath a part that says what it is for. */
  readonly hints?: Readonly<Partial<Record<AddressPart, ReactNode>>>;
  /** The button that unfolds the folded parts, where the form folds them. */
  readonly more?: string;
}

interface Props {
  /** Each part's id is the prefix and the part: "address-flat". */
  readonly idPrefix: string;
  readonly valueOf: (part: AddressPart) => string;
  /** Parts the form does not ask for, as line one where a building was chosen. */
  readonly without?: readonly AddressPart[];
  /** The pincode already checked, shown in its place rather than asked again. */
  readonly shownPincode?: string;
  /** The floor, the tower and the landmark folded away beneath the flat, and the way to unfold them. */
  readonly folded?: { readonly onUnfold: () => void } | undefined;
  readonly marked: readonly AddressPart[];
  /** A marked part's own line beneath it; without one, `describedBy` names the form's one line. */
  readonly errorOf?: (part: AddressPart) => string;
  readonly describedBy?: string;
  readonly disabled?: boolean;
  readonly onChange: (part: AddressPart, value: string) => void;
  readonly words: AddressFieldsWords;
  /** Each part's place in its form, where the form lays them out itself. */
  readonly fieldClassName?: string;
}

function PartInput({ field, props }: { field: AddressField; props: Props }) {
  const { part } = field;
  const isMarked = props.marked.includes(part);
  const error = isMarked && props.errorOf !== undefined ? props.errorOf(part) : null;
  // Marked with no line of its own, it is described by the form's.
  const marked = isMarked && error === null ? { "aria-invalid": true, "aria-describedby": props.describedBy } : {};
  return (
    <Field
      id={`${props.idPrefix}-${part}`}
      label={props.words.labels[part]}
      hint={props.words.hints?.[part]}
      error={error}
      className={props.fieldClassName}
    >
      {(control) => (
        <TextInput
          {...control}
          {...marked}
          value={props.valueOf(part)}
          maxLength={field.maxLength}
          autoComplete={field.autoComplete}
          inputMode={field.inputMode}
          required={field.required}
          aria-required={field.required === true ? "true" : undefined}
          disabled={props.disabled}
          onInput={(event) => {
            props.onChange(part, event.currentTarget.value);
          }}
        />
      )}
    </Field>
  );
}

/** The first part folded away, which the keyboard goes to as they unfold. */
const FIRST_FOLDED = ADDRESS_FIELDS.find(({ folded }) => folded === true)?.part;

export function AddressFields(props: Props) {
  const { words, idPrefix, folded } = props;
  const wasUnfolded = useRef(false);
  useEffect(() => {
    if (folded !== undefined || !wasUnfolded.current || FIRST_FOLDED === undefined) return;
    wasUnfolded.current = false;
    document.getElementById(`${idPrefix}-${FIRST_FOLDED}`)?.focus();
  }, [folded, idPrefix]);
  const shown = ADDRESS_FIELDS.filter(
    ({ part, folded }) => props.without?.includes(part) !== true && (props.folded === undefined || folded !== true),
  );
  // One flat list, the unfolding button a sibling of the flat's field, so a grid spaces it as it spaces the fields.
  return (
    <>
      {shown.flatMap((field) => {
        if (field.part === "pincode" && props.shownPincode !== undefined) {
          return [
            <div key={field.part} className={props.fieldClassName}>
              <p className={typeLook("secondary", classes(strong, styles.label))}>{words.labels.pincode}</p>
              {/* Theirs, so never in a recording of the page. */}
              <p className={classes(typeLook("body", styles.shown), NOT_RECORDED)}>{props.shownPincode}</p>
            </div>,
          ];
        }
        const input = <PartInput key={field.part} field={field} props={props} />;
        if (field.part !== "flat" || props.folded === undefined) return [input];
        return [
          input,
          <Button
            variant="secondary"
            size="small"
            words
            inRow
            key="more"
            onClick={() => {
              wasUnfolded.current = true;
              folded?.onUnfold();
            }}
          >
            {words.more}
          </Button>,
        ];
      })}
    </>
  );
}
