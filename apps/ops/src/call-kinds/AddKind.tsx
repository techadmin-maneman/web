// A kind of call added from the list, in the right drawer as a role is (../roles/RoleForm.tsx): its name, who reviews
// its calls, and the kind it begins as a copy of. It asks before any of that is lost.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import { Drawer } from "@maneman/ui/Drawer";
import form from "@maneman/ui/forms.module.css";
import { LONGEST } from "@rules/policy/call-kind-words.ts";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { heardOfAdd } from "../lib/may-be-in.ts";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { kindsApi, type KindList } from "./kinds-api.ts";

interface Typed {
  readonly name: string;
  readonly team: KindList["teams"][number];
  /** The kind it copies; "" for none. */
  readonly from: string;
}

function Boxes({ list, typed, type }: { list: KindList; typed: Typed; type: (typed: Typed) => void }) {
  const { kinds, teams } = list;
  const { name, team, from } = typed;
  useTyped("name", name);
  useTyped("choices", JSON.stringify([team, from]));
  return (
    <div className={form.fields}>
      <Field label={copy.name} className={form.field} box="name">
        {(control) => (
          <TextInput
            {...control}
            maxLength={LONGEST.name}
            value={name}
            onChange={(event) => {
              type({ ...typed, name: event.target.value });
            }}
          />
        )}
      </Field>
      <Field label={copy.team} className={form.field}>
        {(control) => (
          <Select
            {...control}
            value={team}
            onChange={(event) => {
              type({ ...typed, team: teams.find((each) => each === event.target.value) ?? team });
            }}
          >
            {teams.map((each) => (
              <option key={each} value={each}>
                {copy.teams[each]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={copy.copyFrom} className={form.field} box="copy_from">
        {(control) => (
          <Select
            {...control}
            value={from}
            onChange={(event) => {
              type({ ...typed, from: event.target.value });
            }}
          >
            <option value="">{copy.nothing}</option>
            {kinds.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {kind.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

export function AddKind(props: {
  readonly list: KindList;
  readonly onAdded: () => void;
  readonly onClose: () => void;
}) {
  const { list, onAdded, onClose } = props;
  const [typed, type] = useState<Typed>({ name: "", team: list.teams[0] ?? "growth", from: "" });
  const { close, within, question } = useUnsaved(onClose);
  const { name, team, from } = typed;
  return (
    <Drawer title={copy.add} onClose={close}>
      <AddForm
        asks={false}
        title={copy.add}
        words={{ add: copy.add }}
        errors={copy.errors}
        boxes={["name", "copy_from"]}
        send={async () =>
          heardOfAdd(await kindsApi.add({ name: name.trim(), team, copy_from: from === "" ? null : from }))
        }
        onAdded={onAdded}
        onCancel={close}
      >
        {within(<Boxes list={list} typed={typed} type={type} />)}
      </AddForm>
      {question}
    </Drawer>
  );
}
