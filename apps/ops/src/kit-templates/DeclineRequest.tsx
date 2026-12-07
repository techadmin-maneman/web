// Declining a technician's request for items, with why, which they are told.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { FormRefusal } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import form from "@maneman/ui/forms.module.css";
import { boxError } from "@maneman/web-kit/refusal";
import { MAX_REQUEST_NOTE } from "@rules/config/kit-requests.ts";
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
  const waiting = reason.trim() === "";
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!waiting) void send(() => kitsApi.decline(props.technicianId, props.requestId, reason.trim()));
      }}
    >
      <div className={form.fields}>
        <Field label={copy.reason} error={boxError(copy.errors, failure, "reason")}>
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
      <FormActions>
        <SubmitButton
          icon={ACTION_ICONS.circleX}
          busy={busy}
          disabled={waiting}
          aria-describedby={describedBy("decline-waits", waiting)}
        >
          {copy.confirm}
        </SubmitButton>
        <CancelButton disabled={busy} onClick={props.onCancel} />
      </FormActions>
      <Missing id="decline-waits" what={waiting ? WAITING_FOR.reason : null} />
      <FormRefusal className={form.error} errors={copy.errors} failure={failure} boxes={["reason"]} />
    </form>
  );
}
