// A record's value that one box holds, on a line of its own and changed in a step (./EditableRow.tsx): a line of words,
// words of a few lines, a figure, an amount in rupees, or one of a few choices.
//
//   <ValueRow kind="money" label={copy.cost} paise={tool.cost_paise} mayChange={mayChange} save={saveCost} />

import { rupees, rupeesTyped, withoutCommas } from "@maneman/web-kit/money";
import { useContext, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { InDrawer } from "./Drawer.tsx";
import { EditableRow, type HANDED_ON, type Undo } from "./EditableRow.tsx";
import { NumberInput, Select, TextArea, TextInput, type FieldControl } from "./Field.tsx";
import styles from "./value-row.module.css";
import { EDITING } from "./words.ts";

interface RowProps {
  readonly label: string;
  readonly mayChange: boolean;
  /** Given what the box holds; answers as an EditableRow's does. */
  readonly save: (typed: string) => Promise<string | null | typeof HANDED_ON>;
  readonly undo?: Undo<string>;
  readonly isNew?: boolean;
  readonly rereads?: boolean;
  readonly tall?: boolean;
  readonly id?: string | undefined;
  /** Its name above its value and Change at the row's end, as in a page's narrow column. */
  readonly item?: boolean;
  /** A line beneath its name as it reads. */
  readonly note?: ReactNode;
  /** The value as the step's Now says it, where the row says more. */
  readonly now?: ReactNode;
}

type Kind =
  | {
      readonly kind: "words";
      readonly value: string;
      /** How it reads where it differs from what is typed. */
      readonly shown?: ReactNode;
      readonly maxLength: number;
      readonly type?: "text" | "tel" | "email";
    }
  /** Words of a few lines, as an address prints: its line breaks kept as it reads. */
  | { readonly kind: "lines"; readonly value: string; readonly shown?: ReactNode; readonly maxLength: number }
  | {
      readonly kind: "figure";
      readonly value: number | string | null;
      readonly shown: ReactNode;
      /** What it counts, after it in its box: "days"; or what it is in, ahead of it: "Rs.". */
      readonly unit?: string | undefined;
      readonly before?: string | undefined;
    }
  /** Rupees to the paisa, kept in paise, or null with how that reads: `save` is given them as typed, "2,200" without its comma. */
  | { readonly kind: "money"; readonly paise: number; readonly shown?: undefined }
  | { readonly kind: "money"; readonly paise: number | null; readonly shown: ReactNode }
  | {
      readonly kind: "choice";
      readonly value: string;
      readonly shown?: ReactNode;
      /** Each by its value and the words it reads as. */
      readonly choices: readonly (readonly [string, string])[];
    };

type ValueRowProps = RowProps & Kind;

/** What its box opens with, and how it reads. */
function valueOf(props: Kind): { readonly typed: string; readonly shown: ReactNode } {
  switch (props.kind) {
    case "money":
      if (props.paise === null) return { typed: "", shown: props.shown };
      return { typed: rupeesTyped(props.paise), shown: props.shown ?? rupees(props.paise) };
    case "figure":
      return { typed: props.value === null ? "" : String(props.value), shown: props.shown };
    case "lines":
      return { typed: props.value, shown: <span className={styles.lines}>{props.shown ?? props.value}</span> };
    case "choice": {
      const chosen = props.choices.find(([value]) => value === props.value)?.[1] ?? props.value;
      return { typed: props.value, shown: props.shown ?? chosen };
    }
    case "words":
      return { typed: props.value, shown: props.shown ?? props.value };
  }
}

/** Its box, as wide as the step. */
function boxOf(props: Kind, control: FieldControl, value: string, type: (typed: string) => void) {
  const box = {
    ...control,
    value,
    width: "area",
    onChange: (event: { readonly target: { readonly value: string } }) => {
      type(event.target.value);
    },
  } as const;
  switch (props.kind) {
    case "money":
      return <NumberInput {...box} type="text" inputMode="decimal" before="Rs." />;
    case "figure":
      return <NumberInput {...box} type="text" inputMode="decimal" {...(props.before && { before: props.before })} />;
    case "lines":
      return <TextArea {...box} maxLength={props.maxLength} />;
    case "choice":
      return (
        <Select {...box}>
          {props.choices.map(([each, words]) => (
            <option key={each} value={each}>
              {words}
            </option>
          ))}
        </Select>
      );
    case "words":
      return <TextInput {...box} type={props.type ?? "text"} autoComplete="off" maxLength={props.maxLength} />;
  }
}

export function ValueRow(props: ValueRowProps) {
  const { typed, shown } = valueOf(props);
  const { save } = props;
  const isAmount = props.kind === "money" || (props.kind === "figure" && props.before !== undefined);
  return (
    <EditableRow<string>
      id={props.id}
      label={props.label}
      item={props.item}
      note={props.note}
      now={props.now}
      words={EDITING}
      mayChange={props.mayChange}
      value={shown}
      unit={props.kind === "figure" ? props.unit : undefined}
      start={() => typed}
      save={isAmount ? (given) => save(withoutCommas(given)) : save}
      isNew={props.isNew ?? false}
      undo={props.undo}
      rereads={props.rereads}
      tall={props.tall}
    >
      {(control, value, type) => boxOf(props, control, value, type)}
    </EditableRow>
  );
}

/** A whole figure as typed, or null for an empty box; undefined for anything else, which the row refuses. */
export function figureOrNone(typed: string): number | null | undefined {
  const text = typed.trim();
  if (text === "") return null;
  return /^\d{1,6}$/.test(text) ? Number(text) : undefined;
}

/** Rows that stand together: one to a line on a page; in a drawer two to a row at a desk, and one beneath another short of it. */
export function SettingPairs(props: {
  readonly label?: string;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const inDrawer = useContext(InDrawer);
  return (
    <div
      className={classes(inDrawer ? styles.inPairs : styles.toALine, props.className)}
      role={props.label === undefined ? undefined : "group"}
      aria-label={props.label}
    >
      {props.children}
    </div>
  );
}
