// A kit template, added, copied or changed: its name, and how many it holds of each tool and consumable. Changing one
// changes no kit already issued.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormRefusal } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import form from "@maneman/ui/forms.module.css";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Answer } from "../api.ts";
import { kits as copy } from "../content/kits.ts";
import { useWrite } from "../lib/write.ts";
import { ItemBoxes } from "./ItemBoxes.tsx";
import type { Kits, KitTemplate } from "./kits-api.ts";
import { figureOf } from "./stock-to-send.ts";

const words = copy.templates;

type Draft = Readonly<Record<string, string>>;

const draftOf = (template: KitTemplate | null): Draft =>
  Object.fromEntries((template?.lines ?? []).map((line) => [line.consumable_code, String(line.quantity)]));

export function TemplateForm(props: {
  readonly kits: Kits;
  /** The template it starts from: the one changed, or copied; null for a new one. */
  readonly from: KitTemplate | null;
  readonly send: (template: {
    name: string;
    lines: { consumable_code: string; quantity: number }[];
  }) => Promise<Answer<Kits>>;
  readonly onSaved: (kits: Kits) => void;
  readonly onCancel: () => void;
}) {
  const { kits } = props;
  const [name, setName] = useState(props.from?.name ?? "");
  const [draft, setDraft] = useState<Draft>(() => draftOf(props.from));
  const [unready, setUnready] = useState<Failure | null>(null);
  const { busy, failure, send } = useWrite<Kits>(props.onSaved);
  // A retired item stays in view only in a template that holds it.
  const items = kits.items.filter((item) => item.offered || draft[item.code] !== undefined);
  const figures = items.map((item) => ({ code: item.code, figure: figureOf(draft[item.code] ?? "") }));
  const wrong = (figure: number | null) => figure === null || figure > kits.max_quantity;
  const save = () => {
    const lines = figures.flatMap(({ code, figure }) =>
      figure === null || figure === 0 ? [] : [{ consumable_code: code, quantity: figure }],
    );
    const box = [name.trim() === "" ? "unnamed" : null, lines.length === 0 ? "lines" : null].find(
      (each) => each !== null,
    );
    setUnready(box === undefined ? null : { code: "invalid_request", fields: [box] });
    if (box !== undefined || figures.some(({ figure }) => wrong(figure))) return;
    void send(() => props.send({ name: name.trim(), lines }));
  };
  const refused = unready ?? failure;
  const { errors } = words;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className={form.fields}>
        <Field
          label={words.name}
          className={form.field}
          error={boxError(errors, refused, "name") ?? boxError(errors, refused, "unnamed")}
        >
          {(control) => (
            <TextInput
              {...control}
              maxLength={60}
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setUnready(null);
              }}
            />
          )}
        </Field>
      </div>
      <ItemBoxes
        boxes={items.map((item) => ({
          item,
          value: draft[item.code] ?? "",
          error: wrong(figureOf(draft[item.code] ?? "")) ? words.upTo(kits.max_quantity) : null,
        }))}
        onChange={(code, typed) => {
          setDraft({ ...draft, [code]: typed });
          setUnready(null);
        }}
      />
      <FormActions>
        <SubmitButton busy={busy}>{words.save}</SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <FormRefusal className={form.error} errors={errors} failure={refused} boxes={["name", "unnamed"]} />
    </form>
  );
}
