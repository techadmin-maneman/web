// Letting a technician check in to one visit wherever the geofence puts them, as when the address's pin is a building's,
// far from its door (src/routes/ops/visit-changes.ts). Ops say why; the reason stays with the visit and is shown with a
// no-show's evidence. No board draws it.

import { WAITING_FOR } from "../content/common.ts";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { errorText } from "@maneman/web-kit/refusal";
import { Drawer } from "@maneman/ui/Drawer";
import { Field, TextArea } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useState } from "react";
import { visitDialogStyles as styles } from "../clients/index.ts";
import { dispatch } from "../content.ts";
import { Refusal } from "@maneman/ui/Refusal";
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
      <FormActions>
        <CancelButton />
        <Button type="submit" variant="primary" busy={busy} busyLabel={copy.sending}>
          {copy.confirm}
        </Button>
      </FormActions>
    </form>
  );
}

/** The panel ops let a technician check in from. Closing it says whether they did. */
export function LetIn({
  visitId,
  technician,
  onClose,
}: {
  visitId: string;
  technician: string;
  onClose: (letIn: boolean) => void;
}) {
  const [done, setDone] = useState(false);
  const dismiss = () => {
    onClose(done);
  };
  return (
    <Drawer titleId="let-in-title" title={copy.title(technician)} onClose={dismiss}>
      {done ? (
        <InlineMessage tone="saved">{copy.done(technician)}</InlineMessage>
      ) : (
        <LetInForm
          visitId={visitId}
          onLetIn={() => {
            setDone(true);
          }}
        />
      )}
    </Drawer>
  );
}
