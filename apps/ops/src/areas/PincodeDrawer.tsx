// One pincode's drawer at Settings › Areas (./ServedParts.tsx): its area's name and neighbourhoods (ADR 0347), whether
// we go there and from when, and, while we do not and nothing names it, the way to delete it (ADR 0283).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DeleteAction } from "@maneman/ui/DeleteAction";
import { Field, Checkbox, DateInput, TextInput, TextArea } from "@maneman/ui/Field";
import { errorText } from "@maneman/web-kit/refusal";
import { Button } from "@maneman/ui/Button";
import { useState } from "react";
import type { ServedPincode } from "../api.ts";
import { areas } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import form from "@maneman/ui/forms.module.css";
import { rowOf, type Row } from "./served-draft.ts";
import { areasApi } from "./areas-api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";

const copy = areas.served;

/** The pincode's boxes: its area's name and neighbourhoods, whether we go there, and from when. */
function PincodeBoxes({ next, onChange }: { next: Row; onChange: (next: Row) => void }) {
  return (
    <div className={form.fields}>
      <Field label={copy.columns[1]}>
        {(control) => (
          <TextInput
            {...control}
            maxLength={40}
            value={next.area}
            onChange={(event) => {
              onChange({ ...next, area: event.target.value });
            }}
          />
        )}
      </Field>
      {/* Up to twelve names: a box the drawer's width, a few lines tall, so each stays in sight as it is typed. */}
      <Field label={copy.neighbourhoods.label} hint={copy.neighbourhoods.hint} className={form.wide}>
        {(control) => (
          <TextArea
            {...control}
            rows={3}
            value={next.neighbourhoods}
            onChange={(event) => {
              onChange({ ...next, neighbourhoods: event.target.value });
            }}
          />
        )}
      </Field>
      <Checkbox
        label={copy.columns[2]}
        checked={next.served}
        onChange={(event) => {
          onChange({ ...next, served: event.target.checked });
        }}
      />
      <Field label={copy.columns[3]}>
        {(control) => (
          <DateInput
            {...control}
            width="date"
            value={next.launch_on ?? ""}
            onChange={(event) => {
              onChange({ ...next, launch_on: event.target.value === "" ? null : event.target.value });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** One pincode's settings, a box each, in a drawer beside the table; Save sends them. */
export function PincodeDrawer({
  pincode,
  onSave,
  onDeleted,
  onClose,
}: {
  pincode: ServedPincode;
  /** Sends what was changed of the pincode as the drawer opened on it, or answers why it cannot go. */
  onSave: (next: Row, opened: ServedPincode) => string | null;
  onDeleted: () => void;
  onClose: () => void;
}) {
  // Held, so a colleague's change read meanwhile is not sent back as it was.
  const [opened] = useState(pincode);
  const row = rowOf(opened);
  const id = pincode.pincode;
  const mayDelete = useAccess().mayCall("DELETE /api/pincodes/{pin}");
  const [next, setNext] = useState(row);
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <FormDrawer title={copy.editTitle(id, row.area)} onClose={onClose}>
      <PincodeBoxes next={next} onChange={setNext} />
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="small"
          onClick={() => {
            setRefused(onSave(next, opened));
          }}
        >
          {copy.save}
        </Button>
        <CancelButton onClick={onClose} />
      </FormActions>
      {refused !== null && <Refusal className={form.error} said={refused} />}
      {pincode.deletable && !pincode.served && mayDelete && (
        <div className={form.recordFoot}>
          <DeleteAction
            name={id}
            send={() => areasApi.deletePincode(id)}
            refusal={(code) => errorText(copy.deleteErrors, { code })}
            onDeleted={onDeleted}
          />
        </div>
      )}
    </FormDrawer>
  );
}
