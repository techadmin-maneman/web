// Letting a technician check in to one visit wherever the geofence puts them, as when the address's pin is a building's,
// far from its door (src/routes/ops/visit-changes.ts). Ops say why; the reason stays with the visit and is shown with a
// no-show's evidence. No board draws it.

import { WAITING_FOR } from "../content/common.ts";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { errorText } from "@maneman/web-kit/refusal";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import { Field, TextArea } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { visitDialogStyles as styles } from "../clients/index.ts";
import { dispatch } from "../content.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { dispatchApi } from "./dispatch-api.ts";

const copy = dispatch.letIn;

function LetInForm({ visitId, onLetIn }: { visitId: string; onLetIn: () => void }) {
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const missing = useMissing({ reason: reason.trim() === "" ? WAITING_FOR.reason : null });

  const letIn = () =>
    once(async () => {
      setFailed(null);
      const answer = await dispatchApi.letIn(visitId, reason.trim());
      if (answer.ok) onLetIn();
      else setFailed(errorText(copy.errors, { code: answer.code }));
    });

  return (
    <form onSubmit={missing.press(letIn)}>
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

/** The step of the visit's drawer ops let its technician check in from. It closes once they may, and the message says so. */
export function LetIn({
  visitId,
  technician,
  onClose,
}: {
  visitId: string;
  technician: string;
  onClose: (letIn: boolean) => void;
}) {
  return (
    <DrawerStep
      titleId="let-in-title"
      title={copy.title(technician)}
      onBack={() => {
        onClose(false);
      }}
    >
      <LetInForm
        visitId={visitId}
        onLetIn={() => {
          say({ words: copy.done(technician) });
          onClose(true);
        }}
      />
    </DrawerStep>
  );
}
