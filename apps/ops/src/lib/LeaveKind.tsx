// The kind of a leave, as Frappe HR counts balances (docs/hr/frappe-hr-design.md): chosen where ops record leave, and
// where they approve a technician's ask, which may name another.

import { Field, Select } from "@maneman/ui/Field";
import type { components } from "../api-schema.ts";
import { LEAVE_KINDS } from "../content/leave-kinds.ts";

export type LeaveKind = NonNullable<components["schemas"]["LeaveDecision"]["leave_type"]>;

const KINDS: readonly LeaveKind[] = ["casual", "sick", "privilege", "unpaid"];

export function LeaveKindField(props: {
  readonly value: LeaveKind;
  readonly onChange: (kind: LeaveKind) => void;
  readonly className?: string;
}) {
  return (
    <Field label={LEAVE_KINDS.label} className={props.className}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value as LeaveKind);
          }}
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {LEAVE_KINDS.names[kind]}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
