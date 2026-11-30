// Adding a member of staff: their sign-in email and the role they start with, at a place; more are given from their
// record. Someone already listed is changed from their record, never added twice. They sign in through the console's
// Google group, which the form reminds whoever adds them.

import { AddForm } from "@maneman/ui/AddForm";
import { Field, TextInput } from "@maneman/ui/Field";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { useState } from "react";
import type { RolesBook, StaffList } from "../api.ts";
import { roles } from "../content/roles.ts";
import { settings } from "../content/settings.ts";
import { zonesOfCities } from "../lib/role-preview.ts";
import { alreadyListed, whereOf } from "../lib/staff-places.ts";
import { RoleAdds, RoleFields } from "./StaffRoles.tsx";
import { staffApi } from "./staff-api.ts";

const copy = settings.staff;
/** A role or place refused says what Give a role says: that role is gone, or which role takes which place. */
const roleErrors = roles.person.errors;

export function AddPerson(props: {
  readonly staff: StaffList;
  readonly book: RolesBook;
  readonly onAdded: (staff: StaffList) => void;
  readonly onCancel: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("viewer");
  const [where, setWhere] = useState("national");
  const listed = alreadyListed(props.staff.people, email);
  return (
    <AddForm
      title={copy.form.addTitle}
      words={copy.form}
      errors={{ ...copy.errors, role: roleErrors.role, place: roleErrors.place }}
      boxes={["email", "role", "place"]}
      send={() =>
        listed
          ? Promise.resolve({ ok: false as const, code: "already_listed" })
          : staffApi.saveStaff({ email: email.trim(), active: true, first_role: { role, ...whereOf(where) } })
      }
      onAdded={props.onAdded}
      onCancel={props.onCancel}
    >
      <Note>{copy.form.group}</Note>
      <div className={form.fields}>
        <Field
          label={copy.form.email}
          className={form.field}
          box="email"
          error={listed ? copy.errors.already_listed : null}
        >
          {(control) => (
            <TextInput
              {...control}
              width="area"
              type="email"
              autoComplete="off"
              maxLength={254}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
            />
          )}
        </Field>
        <RoleFields
          book={props.book}
          staff={props.staff}
          role={role}
          where={where}
          onChange={(chosen, at) => {
            setRole(chosen);
            setWhere(at);
          }}
        />
      </div>
      <RoleAdds book={props.book} before={[]} role={role} where={where} zoneOf={zonesOfCities(props.staff.zones)} />
    </AddForm>
  );
}
