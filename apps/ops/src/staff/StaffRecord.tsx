// A member of staff's record: their sign-in email, the mobile their tests go to and whether they are let in, then their roles (./StaffRoles.tsx), and
// the person taken off the list at the foot.

import { VERBS } from "@maneman/brand/action-icons";
import { Field, Select } from "@maneman/ui/Field";
import { mobileDigits } from "@maneman/web-kit/mobile";
import { errorText } from "@maneman/web-kit/refusal";
import type { ReactNode } from "react";
import type { StaffList, StaffPerson } from "../api.ts";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { NoValue } from "@maneman/ui/NoValue";
import { Fact } from "@maneman/ui/DescriptionList";
import { ValueRow } from "@maneman/ui/ValueRow";
import form from "@maneman/ui/forms.module.css";
import { settings } from "../content/settings.ts";
import { phoneWords } from "../lib/phone.ts";
import { whereValue } from "../lib/staff-places.ts";
import { staffApi } from "./staff-api.ts";

const copy = settings.staff;

/** Where a role is given, as its box offers it: nationally, a zone, or a city. */
export function WhereChoice(props: {
  readonly staff: StaffList;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** A zonal head's: a zone alone. */
  readonly zonesOnly?: boolean;
  /** A City manager's: a city alone. */
  readonly citiesOnly?: boolean;
}) {
  const zonesOnly = props.zonesOnly ?? false;
  const citiesOnly = props.citiesOnly ?? false;
  return (
    <Field label={copy.form.place} className={form.field} box="place">
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          {!zonesOnly && !citiesOnly && <option value="national">{copy.national}</option>}
          {!citiesOnly && (
            <optgroup label={copy.zones}>
              {props.staff.zones.map((zone) => (
                <option key={zone.name} value={whereValue({ geography: "zone", place: zone.name })}>
                  {copy.zone(zone.name)}
                </option>
              ))}
            </optgroup>
          )}
          {!zonesOnly && (
            <optgroup label={copy.cities}>
              {props.staff.cities.map((city) => (
                <option key={city} value={whereValue({ geography: "city", place: city })}>
                  {city}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      )}
    </Field>
  );
}

export function StaffRecord(props: {
  readonly staff: StaffList;
  readonly person: StaffPerson;
  readonly mayChange: boolean;
  readonly mayRemove: boolean;
  readonly onSaved: (staff: StaffList) => void;
  readonly onRemoved: (staff: StaffList) => void;
  /** What follows whether they are let in, above taking the person off the list: their roles. */
  readonly children?: ReactNode;
}) {
  const { person, mayChange, onSaved } = props;
  const switchTo = async (active: boolean) => {
    const answer = await staffApi.saveStaff({ email: person.email, active });
    if (answer.ok) onSaved(answer.body);
    return answer.ok ? null : errorText(copy.errors, answer);
  };
  const keepMobile = async (typed: string) => {
    const mobile = typed.trim() === "" ? null : mobileDigits(typed);
    if (mobile === null && typed.trim() !== "") return copy.errors.unreadable_mobile;
    const answer = await staffApi.saveMobile(person.email, mobile);
    if (answer.ok) onSaved(answer.body);
    return answer.ok ? null : errorText(copy.errors, answer);
  };
  const mobile = person.mobile === null ? null : phoneWords(person.mobile);
  return (
    <>
      <div className={form.record}>
        <Fact term={copy.form.email} details={person.email} />
        <ValueRow
          kind="words"
          label={copy.form.mobile}
          type="tel"
          value={mobile ?? ""}
          shown={mobile ?? <NoValue />}
          maxLength={20}
          mayChange={mayChange}
          save={keepMobile}
        />
        <ValueRow
          kind="choice"
          label={copy.columns.state}
          value={person.active ? "active" : "off"}
          choices={[
            ["active", copy.active],
            ["off", copy.inactive],
          ]}
          mayChange={mayChange}
          save={(chosen) => switchTo(chosen === "active")}
        />
      </div>
      {props.children}
      {props.mayRemove && (
        <div className={form.recordFoot}>
          <DeleteAction
            act="staff.remove"
            icon={VERBS.takeOut}
            name={person.email}
            words={copy.removing}
            send={() => staffApi.deleteStaff(person.email)}
            refusal={(code) => errorText(copy.errors, { code })}
            onDeleted={props.onRemoved}
          />
        </div>
      )}
    </>
  );
}
