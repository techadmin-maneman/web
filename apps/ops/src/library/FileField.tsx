// The box a library file is chosen in, and why it can't be used, said as soon as that is known.

import { Field } from "@maneman/ui/Field";
import { FilePick } from "@maneman/ui/FilePick";
import { TextButton } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { PAGES_AT_MOST, pagesOf } from "@rules/policy/library.ts";
import { library as copy } from "../content/library.ts";
import type { Chosen, ChosenFile, FileRefusal } from "./chosen-file.ts";
import type { Listed } from "./library-api.ts";
import type { LeftOut } from "./unreadable.ts";

/** The library's items, and what opens one. */
export interface Others {
  readonly items: readonly Listed[];
  readonly onOpen: (id: string) => void;
  /** The item the file would go in place of, where it is one's own words that are refused. */
  readonly over?: string;
}

function refusalWords(refusal: FileRefusal): string {
  switch (refusal.why) {
    case "too_long":
      return copy.refused.too_long(pagesOf(refusal.text), PAGES_AT_MOST);
    case "twice":
      return `${copy.refused.twice}.`;
    case "empty":
    case "locked":
    case "damaged":
    case "old":
    case "other":
    case "too_big":
    case "failed":
      return copy.refused[refusal.why];
  }
}

/** What the file's box waits for, before the file can be sent. */
export function fileError(chosen: Chosen): string {
  if (chosen.state === "refused") return refusalWords(chosen.refusal);
  return chosen.state === "reading" ? copy.reading : copy.choose;
}

const leftOutWords = (left: LeftOut): string =>
  left.what === "parts" ? copy.leftOut.parts(left.parts) : copy.leftOut[left.what](left.pages);

/** Why the file is refused, with the item that has the same words to open. */
function Refused({ refusal, others }: { refusal: FileRefusal; others: Others }) {
  if (refusal.why === "twice" && refusal.item !== null && refusal.item === others.over) return copy.refused.in_use;
  const other = refusal.why === "twice" ? others.items.find(({ id }) => id === refusal.item) : undefined;
  if (other === undefined) return refusalWords(refusal);
  return (
    <>
      {copy.refused.twice}
      {copy.refused.as}
      <TextButton
        compact
        onClick={() => {
          others.onOpen(other.id);
        }}
      >
        {other.name}
      </TextButton>
      .
    </>
  );
}

export function FileField(props: {
  readonly file: ChosenFile;
  readonly others: Others;
  /** Pressed with no file to send: the box says what it waits for. */
  readonly missing?: boolean;
}) {
  const { chosen, choose, sending } = props.file;
  const refused = chosen.state === "refused" ? <Refused refusal={chosen.refusal} others={props.others} /> : undefined;
  const waits = props.missing === true && chosen.state !== "read" ? fileError(chosen) : undefined;
  const leftOut = chosen.state === "read" ? chosen.leftOut.map(leftOutWords).join(" ") : "";
  return (
    <Field
      label={copy.file}
      className={classes(form.field, form.wide)}
      box="file"
      hint={leftOut === "" ? undefined : <span role="status">{leftOut}</span>}
      announce={chosen.state === "refused" || waits !== undefined}
      error={refused ?? waits}
    >
      {(control) => (
        <FilePick
          {...control}
          words={copy.pick}
          accept=".txt,.docx,.pdf"
          disabled={sending}
          onChange={(event) => {
            choose(event.target.files?.[0] ?? null);
          }}
        />
      )}
    </Field>
  );
}
