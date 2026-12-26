// A note on a call, which leaves it where it is in the list.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, TextArea } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useState } from "react";
import { calls } from "../content/calls.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { callsApi } from "./calls-api.ts";
import type { DrawerProps } from "./ReviewDrawers.tsx";

const copy = calls.page;

function NoteBox({ note, type }: { readonly note: string; readonly type: (note: string) => void }) {
  useTyped("note", note);
  return (
    <div className={form.fields}>
      <Field label={copy.note.box} className={classes(form.field, form.wide)} box="note">
        {(control) => (
          <TextArea
            {...control}
            rows={5}
            maxLength={1000}
            value={note}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function NoteDrawer({ call, onCall, onClose }: DrawerProps) {
  const [note, type] = useState("");
  const { close, within, question } = useUnsaved(onClose);
  return (
    <FormDrawer title={copy.note.title} sub={`${call.person}, ${call.kind}`} onClose={close}>
      <AddForm
        title={copy.note.title}
        words={{ add: copy.note.title }}
        errors={copy.errors}
        boxes={["note"]}
        missing={note.trim() === "" ? "note" : null}
        send={async () => heardOfAdd(await callsApi.note(call.id, note.trim()))}
        onAdded={({ call: noted }) => {
          onCall(noted);
          onClose();
        }}
        onCancel={close}
      >
        {within(<NoteBox note={note} type={type} />)}
      </AddForm>
      {question}
    </FormDrawer>
  );
}
