// What moving, losing or retiring a tool asks, in the foot of its record: where to, or what happened.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { FormRefusal } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import form from "@maneman/ui/forms.module.css";
import { boxError } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Answer } from "../api.ts";
import { WAITING_FOR } from "../content/common.ts";
import { tools as copy } from "../content/tools.ts";
import { useWrite } from "../lib/write.ts";
import styles from "./tools.module.css";
import { toolsApi, type Tool, type Tools } from "./tools-api.ts";

const { errors } = copy;

type Place = Tools["places"][number];

export function MoveForm(props: {
  readonly tool: Tool;
  readonly places: readonly Place[];
  readonly onMoved: (tools: Tools, kind: Place["kind"]) => void;
  readonly onCancel: () => void;
}) {
  const { tool, places } = props;
  const [to, setTo] = useState(places[0]?.id ?? "");
  // One sending however often it is tried.
  const [deliveryId] = useState(() => crypto.randomUUID());
  const { busy, failure, send } = useWrite<Tools>((next) => {
    props.onMoved(next, places.find((place) => place.id === to)?.kind ?? "warehouse");
  });
  return (
    <form
      noValidate
      className={styles.asking}
      onSubmit={(event) => {
        event.preventDefault();
        void send(() => toolsApi.moveTool(tool.id, { to, delivery_id: deliveryId }));
      }}
    >
      <Field label={copy.move.to} error={boxError(errors, failure, "to")}>
        {(control) => (
          <Select
            {...control}
            autoFocus
            width="choice"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          >
            {places.map((place) => (
              <option key={place.id} value={place.id}>
                {place.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <FormActions>
        <SubmitButton icon={ACTION_ICONS.arrowRightLeft} busy={busy}>
          {copy.move.confirm}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <FormRefusal className={form.error} errors={errors} failure={failure} boxes={["to"]} />
    </form>
  );
}

export function NoteForm(props: {
  readonly words: { readonly note: string; readonly confirm: string };
  readonly icon: string;
  readonly send: (note: string) => Promise<Answer<Tools>>;
  readonly onSent: (tools: Tools) => void;
  readonly onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  const { busy, failure, send } = useWrite<Tools>(props.onSent);
  const waiting = note.trim() === "";
  return (
    <form
      noValidate
      className={styles.asking}
      onSubmit={(event) => {
        event.preventDefault();
        if (!waiting) void send(() => props.send(note.trim()));
      }}
    >
      <Field label={props.words.note} error={boxError(errors, failure, "note")}>
        {(control) => (
          <TextArea
            {...control}
            autoFocus
            maxLength={200}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        )}
      </Field>
      <FormActions>
        <SubmitButton
          icon={props.icon}
          variant="danger"
          busy={busy}
          disabled={waiting}
          aria-describedby={describedBy("tool-note-waits", waiting)}
        >
          {props.words.confirm}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Missing id="tool-note-waits" what={waiting ? WAITING_FOR.note : null} />
      <FormRefusal className={form.error} errors={errors} failure={failure} boxes={["note"]} />
    </form>
  );
}
