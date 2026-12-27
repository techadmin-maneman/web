// A caller to play when a kind of call is tried, kept from a real one (../calls/KeepCaller.tsx) or written by hand
// (../call-kinds/AddCaller.tsx): what to say, and when the call goes well (@rules/policy/kept-callers.ts).

import { Field, TextArea, TextInput } from "@maneman/ui/Field";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { LONGEST_CALLER, type Caller, type CallerPart } from "@rules/policy/kept-callers.ts";
import { useState, type ComponentProps } from "react";
import { calls } from "../content/calls.ts";
import { AddFormDrawer } from "./AddFormDrawer.tsx";
import { useTyped } from "./Unsaved.tsx";

const { keep: copy } = calls.page;
const wide = classes(form.field, form.wide);
const BOXES = ["name", "part", "goes_well"] as const satisfies readonly CallerPart[];

function Boxes({ caller, give }: { readonly caller: Caller; readonly give: (caller: Caller) => void }) {
  useTyped("name", caller.name);
  useTyped("part", `${caller.part}\n${caller.goes_well}`);
  return (
    <div className={form.fields}>
      <Field label={copy.name} className={wide} box="name">
        {(control) => (
          <TextInput
            {...control}
            maxLength={LONGEST_CALLER.name}
            value={caller.name}
            onChange={(event) => {
              give({ ...caller, name: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.part} className={wide} hint={copy.hint} box="part">
        {(control) => (
          <TextArea
            {...control}
            maxLength={LONGEST_CALLER.part}
            value={caller.part}
            onChange={(event) => {
              give({ ...caller, part: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.goesWell} className={wide} box="goes_well">
        {(control) => (
          <TextInput
            {...control}
            maxLength={LONGEST_CALLER.goes_well}
            value={caller.goes_well}
            onChange={(event) => {
              give({ ...caller, goes_well: event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

type Drawer = ComponentProps<typeof AddFormDrawer<unknown>>;
/** A name its kind has already is refused at the name's box. */
const atItsBox = (answer: Awaited<ReturnType<Drawer["send"]>>): typeof answer =>
  answer.ok || answer.code !== "name_taken"
    ? answer
    : { ...answer, code: "invalid_request", fields: ["name.name_taken"] };

export function CallerDrawer({
  send,
  ...frame
}: Pick<Drawer, "title" | "sub" | "add" | "errors" | "onAdded" | "onClose"> & {
  readonly send: (caller: Caller) => ReturnType<Drawer["send"]>;
}) {
  const [caller, give] = useState<Caller>({ name: "", part: "", goes_well: "" });
  return (
    <AddFormDrawer
      {...frame}
      boxes={BOXES}
      missing={BOXES.filter((box) => caller[box].trim() === "")}
      send={async () => atItsBox(await send(caller))}
    >
      <Boxes caller={caller} give={give} />
    </AddFormDrawer>
  );
}
