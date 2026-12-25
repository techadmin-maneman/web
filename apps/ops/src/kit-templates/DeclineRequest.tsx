// Declining a technician's request for items, with why, which they are told.

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { Refused } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import form from "@maneman/ui/forms.module.css";
import { boxError } from "@maneman/web-kit/refusal";
import { MAX_REQUEST_NOTE } from "@rules/config/kit-requests.ts";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import { WAITING_FOR } from "../content/common.ts";
import { kits } from "../content/kits.ts";
import { useWrite } from "../lib/write.ts";
import { kitsApi, type TechnicianItems } from "./kits-api.ts";

const copy = kits.decline;

export function DeclineRequest(props: {
  readonly technicianId: string;
  readonly requestId: string;
  readonly onDeclined: (kit: TechnicianItems) => void;
  readonly onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  const { busy, failure, send } = useWrite<TechnicianItems>(props.onDeclined);
  const missing = useMissing({ reason: reason.trim() === "" ? WAITING_FOR.reason : null }, (box) =>
    boxError(copy.errors, failure, box),
  );
  return (
    <form
      noValidate
      onSubmit={missing.press(() => send(() => kitsApi.decline(props.technicianId, props.requestId, reason.trim())))}
    >
      <div className={form.fields}>
        <Field label={copy.reason} error={missing.at("reason")}>
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_REQUEST_NOTE}
              // The field stands where the button that asked for it stood, so the keyboard goes to it.
              autoFocus
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Refused errors={copy.errors} failed={failure} boxes={["reason"]} />
      <FormActions>
        <CancelButton disabled={busy} onClick={props.onCancel} />
        <Button type="submit" variant="secondary" words busy={busy}>
          {copy.confirm}
        </Button>
      </FormActions>
    </form>
  );
}
