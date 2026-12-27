// A note on a call, which leaves it where it is in the list.

import { Field, TextArea } from "@maneman/ui/Field";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { useState } from "react";
import { calls } from "../content/calls.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useTyped } from "../lib/Unsaved.tsx";
import { AddFormDrawer } from "../lib/AddFormDrawer.tsx";
import { callsApi, nameOf } from "./calls-api.ts";
import type { DrawerProps } from "./ReviewDrawers.tsx";
import { changedSince, useMe, type Since } from "./reviewing.ts";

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

export function NoteDrawer(props: DrawerProps & { readonly onSince: (since: Since | null) => void }) {
  const { call, onCall, onClose } = props;
  const [opened] = useState(call);
  const me = useMe();
  const [note, type] = useState("");
  return (
    <AddFormDrawer
      title={copy.note.title}
      sub={`${nameOf(call)}, ${call.kind}`}
      add={copy.note.title}
      errors={copy.errors}
      boxes={["note"]}
      missing={note.trim() === "" ? ["note"] : []}
      send={async () => {
        const sent = heardOfAdd(await callsApi.note(call.id, note.trim()));
        return sent.ok ? { ok: true, body: await callsApi.call(call.id) } : sent;
      }}
      onAdded={(now) => {
        if (now.ok) {
          onCall(now.body.call);
          props.onSince(changedSince(opened, now.body.call, me));
        }
        onClose();
      }}
      onClose={onClose}
    >
      <NoteBox note={note} type={type} />
    </AddFormDrawer>
  );
}
