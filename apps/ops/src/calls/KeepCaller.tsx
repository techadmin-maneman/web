// A caller kept from a call, to play when its kind is tried: what to say and when the call goes well, in words that
// tell nothing of the person (@rules/policy/kept-callers.ts), as the card outlives the call.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, TextArea, TextInput } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { LONGEST_CALLER, type Caller, type CallerPart } from "@rules/policy/kept-callers.ts";
import { useState } from "react";
import { calls } from "../content/calls.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { callsApi } from "./calls-api.ts";
import type { DrawerProps } from "./ReviewDrawers.tsx";

const { keep: copy, errors } = calls.page;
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
            rows={5}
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

export function KeepCaller({ call, onClose, onKept }: DrawerProps & { readonly onKept: () => void }) {
  const [caller, give] = useState<Caller>({ name: "", part: "", goes_well: "" });
  const { close, within, question } = useUnsaved(onClose);
  return (
    <FormDrawer title={copy.title} sub={call.kind} onClose={close}>
      <AddForm
        title={copy.title}
        words={{ add: copy.add }}
        errors={errors}
        boxes={BOXES}
        missing={BOXES.filter((box) => caller[box].trim() === "")}
        send={async () => heardOfAdd(await callsApi.keepCaller(call.id, caller))}
        onAdded={() => {
          onKept();
          onClose();
        }}
        onCancel={close}
      >
        {within(<Boxes caller={caller} give={give} />)}
      </AddForm>
      {question}
    </FormDrawer>
  );
}
