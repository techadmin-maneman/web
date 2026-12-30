// Whether each person's roles are enforced yet, over the people of Settings' Staff (./Staff.tsx), and the switch.

import { VERBS } from "@maneman/brand/action-icons";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import form from "@maneman/ui/forms.module.css";
import { Note } from "@maneman/ui/Note";
import { Panel } from "@maneman/ui/Panel";
import { PanelLoading } from "@maneman/ui/States";
import { longDate } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import type { StaffList } from "../api.ts";
import { settings } from "../content/settings.ts";
import { whoWords } from "../lib/who.ts";
import { staffApi } from "./staff-api.ts";

const copy = settings.staff;

/** Its panel while the page is read, so the people beneath stand where they will. */
export function EnforcementWaits() {
  return (
    <Panel titleId="staff-enforcement" title={copy.enforcement.title}>
      <PanelLoading shape="text" />
    </Panel>
  );
}

export function Enforcement(props: { readonly staff: StaffList; readonly onChanged: (staff: StaffList) => void }) {
  const { staff, onChanged } = props;
  const words = copy.enforcement;
  const on = staff.enforced.on;
  const { set_by: setBy, set_at: setAt } = staff.enforced;
  return (
    <Panel titleId="staff-enforcement" title={words.title}>
      <Note>{on ? words.on : words.off}</Note>
      {setBy !== null && setAt !== null && <Note>{words.setBy(whoWords(setBy), longDate(setAt))}</Note>}
      {staff.may_run_access && (
        <div className={form.recordFoot}>
          <DeleteAction
            act="access.switch"
            icon={on ? VERBS.switchOff : VERBS.switchOn}
            key={String(on)}
            name={copy.title}
            tone={on ? "danger" : "primary"}
            words={on ? words.stopping : words.starting}
            typed={on ? words.typed : undefined}
            send={() => staffApi.setEnforcement(!on)}
            refusal={(code) => errorText(words.errors, { code })}
            onDeleted={onChanged}
          />
        </div>
      )}
    </Panel>
  );
}
