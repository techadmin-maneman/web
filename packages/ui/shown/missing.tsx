// The library page's form with boxes still to fill (./messages.tsx).

import { useState } from "react";
import { Button } from "../Button.tsx";
import { ChoiceGroup, Field, Radio, TextInput } from "../Field.tsx";
import { FilePick } from "../FilePick.tsx";
import form from "../forms.module.css";
import { useMissing } from "../useMissing.ts";
import { nothing, opening, PressedOpen, shown, type Sample } from "./sample.tsx";
import { ACTS, FIELDS } from "./words.ts";

/** Pressed as it stands, its button marks each box, with its words where it has some, and goes to the first. */
function StillToFill() {
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState(false);
  const [file, setFile] = useState(false);
  const missing = useMissing({
    name: name === "" ? "" : null,
    refund: chosen ? null : FIELDS.noRefund,
    file: file ? null : "",
  });
  const choose = () => {
    setChosen(true);
  };
  return (
    <form className={form.fields} onSubmit={missing.press(nothing)}>
      <Field label={FIELDS.name} className={form.field} error={missing.at("name")}>
        {(control) => (
          <TextInput
            {...control}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        )}
      </Field>
      <ChoiceGroup ruled legend={FIELDS.refund} error={missing.at("refund")}>
        <Radio name="library-missing" label={FIELDS.full} onChange={choose} />
        <Radio name="library-missing" label={FIELDS.part} onChange={choose} />
      </ChoiceGroup>
      <Field label={FIELDS.photos} className={form.field} error={missing.at("file")}>
        {(control) => (
          <FilePick
            {...control}
            words={FIELDS.file}
            onChange={(event) => {
              setFile(event.target.files?.length === 1);
            }}
          />
        )}
      </Field>
      <Button type="submit" variant="primary">
        {ACTS.send}
      </Button>
    </form>
  );
}

export const stillToFill: readonly Sample[] = [
  ...shown("Field", [["In a form still to fill", () => <StillToFill />]], ["card"]),
  opening("Field", "Pressed while still to fill", "missing", () => (
    <PressedOpen>
      <StillToFill />
    </PressedOpen>
  )),
];
