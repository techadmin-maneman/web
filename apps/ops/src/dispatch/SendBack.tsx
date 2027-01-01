// Sending a landed step back to the visit's technician, with why, a step of the visit's drawer opened from its
// story (docs/decisions/0246-closed-and-sent-back.md). Their phone opens the step again and shows the reason.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { CancelButton } from "@maneman/ui/CancelButton";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field, TextArea } from "@maneman/ui/Field";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { visitDialogStyles as styles } from "../clients/index.ts";
import { dispatch } from "../content.ts";
import { dispatchApi, type SentBackKind } from "./dispatch-api.ts";

const copy = dispatch.drawer.story.sendBack;

function SendBackForm({ visitId, kind, onSent }: { visitId: string; kind: SentBackKind; onSent: () => void }) {
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null });

  const send = () =>
    once(async () => {
      setFailed(null);
      const answer = await dispatchApi.sendBack(visitId, kind, reason.trim());
      if (answer.ok) onSent();
      else setFailed(errorText(copy.errors, { code: answer.code }));
    });

  return (
    <form onSubmit={missing.press(send)}>
      <Field className={styles.field} label={copy.reason} error={missing.at("reason")}>
        {(control) => (
          <TextArea
            {...control}
            className={styles.reason}
            maxLength={REASON_MAX_CHARS}
            value={reason}
            disabled={busy}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
        )}
      </Field>
      {failed !== null && <Refusal className={styles.error} said={failed} />}
      <ActionBar cancel={<CancelButton />}>
        <Button type="submit" variant="primary" busy={busy} busyLabel={copy.sending}>
          {copy.confirm}
        </Button>
      </ActionBar>
    </form>
  );
}

/** The reason and its Send back, with what goes back named beneath the title. */
export function SendBack(props: {
  readonly visitId: string;
  readonly kind: SentBackKind;
  readonly what: string;
  readonly onSent: () => void;
  readonly onBack: () => void;
}) {
  return (
    <DrawerStep title={copy.action} sub={props.what} onBack={props.onBack}>
      <SendBackForm visitId={props.visitId} kind={props.kind} onSent={props.onSent} />
    </DrawerStep>
  );
}
