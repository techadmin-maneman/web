// What moving, losing or retiring a tool asks, in the foot of its record: where to, or what happened.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { Refused } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { boxError } from "@maneman/web-kit/refusal";
import { useMissing } from "@maneman/ui/useMissing";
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
      <Refused errors={errors} failed={failure} boxes={["to"]} />
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button type="submit" variant="primary" busy={busy}>
          {copy.move.confirm}
        </Button>
      </FormActions>
    </form>
  );
}

export function NoteForm(props: {
  readonly words: { readonly note: string; readonly confirm: string };
  readonly send: (note: string) => Promise<Answer<Tools>>;
  readonly onSent: (tools: Tools) => void;
  readonly onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  const { busy, failure, send } = useWrite<Tools>(props.onSent);
  const missing = useMissing({ note: note.trim() === "" ? WAITING_FOR.note : null }, (box) =>
    boxError(errors, failure, box),
  );
  return (
    <form noValidate className={styles.asking} onSubmit={missing.press(() => send(() => props.send(note.trim())))}>
      <Field label={props.words.note} error={missing.at("note")}>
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
      <Refused errors={errors} failed={failure} boxes={["note"]} />
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button type="submit" variant="secondary" words tone="danger" busy={busy}>
          {props.words.confirm}
        </Button>
      </FormActions>
    </form>
  );
}
