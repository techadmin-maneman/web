// A role of the business's own, added: its name and a level in each area, from nothing or copied from another role.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, Select, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { AREAS, type Area } from "@rules/policy/areas.ts";
import { LEVELS } from "@rules/policy/access.ts";
import { useState } from "react";
import type { RoleSave, RolesBook } from "../api.ts";
import { roles } from "../content/roles.ts";
import { rolesApi } from "./roles-api.ts";

const copy = roles;

type Levels = RoleSave["levels"];

/** An area's level as its box offers it: none, view, act or manage. */
export const LEVEL_CHOICES = [
  ["none", copy.levels.none],
  ...LEVELS.map((level) => [level, copy.levels[level]] as const),
] as const;

/** The levels with one area's changed; none leaves the area out. */
export function withLevel(levels: Levels, area: Area, chosen: string): Levels {
  const level = LEVELS.find((each) => each === chosen);
  const rest = Object.fromEntries(Object.entries(levels).filter(([each]) => each !== area));
  return level === undefined ? rest : { ...rest, [area]: level };
}

export function RoleForm(props: {
  /** The role copied, its name and levels the form's start. */
  readonly from?: { readonly name: string; readonly levels: Levels };
  readonly onAdded: (book: RolesBook) => void;
  readonly onCancel: () => void;
}) {
  const [name, setName] = useState(props.from === undefined ? "" : copy.copyName(props.from.name));
  const [levels, setLevels] = useState<Levels>(props.from?.levels ?? {});
  return (
    <AddForm
      title={copy.addTitle}
      words={{ add: copy.save }}
      errors={copy.errors}
      boxes={["name"]}
      send={() => rolesApi.addRole({ name: name.trim(), levels })}
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <div className={form.fields}>
        <Field label={copy.name} className={form.field} box="name">
          {(control) => (
            <TextInput
              {...control}
              maxLength={40}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          )}
        </Field>
        {AREAS.map((area) => (
          <Field key={area} label={copy.areas[area]} className={form.field}>
            {(control) => (
              <Select
                {...control}
                width="choice"
                value={levels[area] ?? "none"}
                onChange={(event) => {
                  setLevels(withLevel(levels, area, event.target.value));
                }}
              >
                {LEVEL_CHOICES.map(([value, words]) => (
                  <option key={value} value={value}>
                    {words}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ))}
      </div>
    </AddForm>
  );
}
