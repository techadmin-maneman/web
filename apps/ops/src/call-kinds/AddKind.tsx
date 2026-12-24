// A kind of call added from the list, in the right drawer as a role is (../roles/RoleForm.tsx): its name, who reviews
// its calls, and the kind it begins as a copy of.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { LONGEST } from "@rules/policy/call-kind-words.ts";
import { useState } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { kindsApi, type KindList } from "./kinds-api.ts";

export function AddKind(props: {
  readonly list: KindList;
  readonly onAdded: () => void;
  readonly onCancel: () => void;
}) {
  const { kinds, teams } = props.list;
  const [name, setName] = useState("");
  const [team, setTeam] = useState(teams[0] ?? "growth");
  const [from, setFrom] = useState("");
  return (
    <AddForm
      title={copy.add}
      words={{ add: copy.add }}
      errors={copy.errors}
      boxes={["name", "copy_from"]}
      send={() => kindsApi.add({ name: name.trim(), team, copy_from: from === "" ? null : from })}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              maxLength={LONGEST.name}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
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
                setTeam(teams.find((each) => each === event.target.value) ?? team);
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
                setFrom(event.target.value);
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
    </AddForm>
  );
}
