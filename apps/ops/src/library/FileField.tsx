// The box a library file is chosen in, and why it can't be used, said as soon as that is known.

import { Field } from "@maneman/ui/Field";
import { FilePick } from "@maneman/ui/FilePick";
import { TextButton } from "@maneman/ui/TextLink";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { PAGES_AT_MOST, pagesOf } from "@rules/policy/library.ts";
import { library as copy } from "../content/library.ts";
import type { ChosenFile, FileRefusal } from "./chosen-file.ts";
import type { Listed } from "./library-api.ts";

/** The library's items, and what opens one. */
export interface Others {
  readonly items: readonly Listed[];
  readonly onOpen: (id: string) => void;
}

export function refusalWords(refusal: FileRefusal): string {
  switch (refusal.why) {
    case "too_long":
      return copy.refused.too_long(pagesOf(refusal.text), PAGES_AT_MOST);
    case "twice":
      return `${copy.refused.twice}.`;
    case "empty":
    case "locked":
    case "damaged":
    case "other":
    case "too_big":
    case "failed":
      return copy.refused[refusal.why];
  }
}

/** Why the file is refused, with the item that has the same words to open. */
function Refused({ refusal, others }: { refusal: FileRefusal; others: Others }) {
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

export function FileField({ file: { chosen, choose }, others }: { file: ChosenFile; others: Others }) {
  return (
    <Field
      label={copy.file}
      className={classes(form.field, form.wide)}
      box="file"
      announce={chosen.state === "refused"}
      error={chosen.state === "refused" ? <Refused refusal={chosen.refusal} others={others} /> : undefined}
    >
      {(control) => (
        <FilePick
          {...control}
          words={copy.pick}
          accept=".txt,.docx,.pdf"
          onChange={(event) => {
            choose(event.target.files?.[0] ?? null);
          }}
        />
      )}
    </Field>
  );
}
