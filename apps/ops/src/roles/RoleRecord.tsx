// A role opened from Roles: its level in each area. A built-in one only reads, and is copied to make one of the
// business's own; one of their own is renamed and changed an area at a time, and deleted, which takes it back from
// whoever holds it once they are named.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import { errorText } from "@maneman/web-kit/refusal";
import { AREAS } from "@rules/policy/areas.ts";
import type { RoleSave, RolesBook } from "../api.ts";
import { roles } from "../content/roles.ts";
import { LEVEL_CHOICES, withLevel } from "./RoleForm.tsx";
import { rolesApi } from "./roles-api.ts";

const copy = roles;

/** A role as Roles lists it: a built-in one by its key, one of the business's own by its id. */
export interface RoleRow {
  readonly id: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly levels: RoleSave["levels"];
}

/** Who holds a role, each once. */
export const holdersOf = (book: RolesBook, role: string): string[] => [
  ...new Set(book.held.filter((each) => each.role === role).map((each) => each.email)),
];

function BuiltIn(props: { readonly role: RoleRow; readonly mayShape: boolean; readonly onCopy: () => void }) {
  return (
    <>
      <Note>{copy.fixed}</Note>
      <div className={form.record}>
        {AREAS.map((area) => (
          <Fact key={area} term={copy.areas[area]} details={copy.levels[props.role.levels[area] ?? "none"]} />
        ))}
      </div>
      {props.mayShape && (
        <div className={form.recordFoot}>
          <Button variant="secondary" size="small" icon={VERBS.copy} onClick={props.onCopy}>
            {copy.copy}
          </Button>
        </div>
      )}
    </>
  );
}

export function RoleRecord(props: {
  readonly book: RolesBook;
  readonly role: RoleRow;
  readonly mayShape: boolean;
  readonly onChanged: (book: RolesBook) => void;
  readonly onDeleted: () => void;
  readonly onCopy: () => void;
}) {
  const { role, mayShape } = props;
  if (role.builtIn) return <BuiltIn role={role} mayShape={mayShape} onCopy={props.onCopy} />;
  const save = async (change: RoleSave) => {
    const answer = await rolesApi.changeRole(role.id, change);
    if (answer.ok) props.onChanged(answer.body);
    return answer.ok ? null : errorText(copy.errors, answer);
  };
  const holders = holdersOf(props.book, role.id);
  /** A refusal for holders the page had not named reads the roles again, so the next ask names them. */
  const remove = async () => {
    const answer = await rolesApi.deleteRole(role.id, holders.length > 0);
    if (!answer.ok && answer.code === "in_use") {
      const again = await rolesApi.roles();
      if (again.ok) props.onChanged(again.body);
    }
    return answer;
  };
  return (
    <>
      <div className={form.record}>
        <ValueRow
          kind="words"
          label={copy.name}
          value={role.name}
          maxLength={40}
          mayChange={mayShape}
          save={(typed) => save({ name: typed.trim(), levels: role.levels })}
        />
        {AREAS.map((area) => (
          <ValueRow
            kind="choice"
            key={area}
            label={copy.areas[area]}
            value={role.levels[area] ?? "none"}
            choices={LEVEL_CHOICES}
            mayChange={mayShape}
            save={(chosen) => save({ name: role.name, levels: withLevel(role.levels, area, chosen) })}
          />
        ))}
      </div>
      {mayShape && (
        <div className={form.recordFoot}>
          <DeleteAction
            act="role.delete"
            name={role.name}
            words={
              holders.length === 0
                ? copy.deleting
                : { ...copy.deleting, warning: (name) => copy.heldWarning(name, holders.join(", ")) }
            }
            send={remove}
            refusal={(code) => errorText(copy.errors, { code })}
            onDeleted={props.onDeleted}
          />
        </div>
      )}
    </>
  );
}
