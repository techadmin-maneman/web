// A kit template, added, copied or changed: its name, and how many it holds of each tool and consumable. Changing one
// changes no kit already issued.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextInput } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { FormRefusal } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import form from "@maneman/ui/forms.module.css";
import { boxError } from "@maneman/web-kit/refusal";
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

/** What Save still waits for; null once it can. */
function waitingFor(draft: { readonly name: string; readonly wrong: boolean; readonly empty: boolean }): string | null {
  if (draft.name.trim() === "") return words.waits.name;
  if (draft.wrong) return copy.send.waits.check;
  return draft.empty ? copy.send.waits.item : null;
}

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
  const { busy, failure, send } = useWrite<Kits>(props.onSaved);
  // A retired item stays in view only in a template that holds it.
  const items = kits.items.filter((item) => item.offered || draft[item.code] !== undefined);
  const figures = items.map((item) => ({ code: item.code, figure: figureOf(draft[item.code] ?? "") }));
  const wrong = (figure: number | null) => figure === null || figure > kits.max_quantity;
  const lines = figures.flatMap(({ code, figure }) =>
    figure === null || figure === 0 ? [] : [{ consumable_code: code, quantity: figure }],
  );
  const waits = waitingFor({ name, wrong: figures.some(({ figure }) => wrong(figure)), empty: lines.length === 0 });
  const { errors } = words;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (waits === null) void send(() => props.send({ name: name.trim(), lines }));
      }}
    >
      <div className={form.fields}>
        <Field label={words.name} className={form.field} error={boxError(errors, failure, "name")}>
          {(control) => (
            <TextInput
              {...control}
              maxLength={60}
              autoComplete="off"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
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
        }}
      />
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={waits !== null}
          aria-describedby={describedBy("template-waits", waits !== null)}
        >
          {words.save}
        </Button>
      </FormActions>
      <Missing id="template-waits" what={waits} />
      <FormRefusal className={form.error} errors={errors} failure={failure} boxes={["name"]} />
    </form>
  );
}
