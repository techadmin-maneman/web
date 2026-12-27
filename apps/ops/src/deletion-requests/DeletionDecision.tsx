// A deletion request's decision, in its drawer (./DeletionsScreen.tsx): Delete or Reject, each asked about before it
// is sent. Erasing cannot be undone, so it is confirmed against what it destroys and the client's own number; a
// rejection needs its reason.

import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, TextArea } from "@maneman/ui/Field";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useMissing } from "@maneman/ui/useMissing";
import { type RefObject } from "react";
import { deletions } from "../content/decisions.ts";
import styles from "./deletions-screen.module.css";
import shared from "./erasure.module.css";

export type Choice = "delete" | "reject";

const copy = deletions.queue;

/** Why the request is rejected, which the route will not take without, and the buttons that send it or go back. */
export function RejectReason(props: {
  reason: string;
  sending: boolean;
  onReason: (reason: string) => void;
  onReject: () => void;
  onCancel: () => void;
}) {
  const { reason, sending } = props;
  // The field stands where the button that asked for it stood, so the keyboard goes to it, once the drawer has opened.
  const box = useFocusOnMount<HTMLTextAreaElement>();
  const missing = useMissing({ reason: reason.trim() === "" ? "" : null });
  return (
    <div className={shared.reason}>
      <Field label={copy.reason.label} error={missing.at("reason")}>
        {(control) => (
          <TextArea
            {...control}
            ref={box}
            className={styles.reasonField}
            maxLength={REASON_MAX_CHARS}
            value={reason}
            onChange={(event) => {
              props.onReason(event.target.value);
            }}
          />
        )}
      </Field>
      <div className={shared.actions}>
        <CancelButton disabled={sending} onClick={props.onCancel} />
        <Button
          words
          variant="secondary"
          busy={sending}
          busyLabel={copy.rejecting}
          onClick={missing.press(props.onReject)}
        >
          {copy.reason.confirm}
        </Button>
      </div>
    </div>
  );
}

/** The two decisions in the drawer, each asked about before it is sent. */
export function Choices(props: {
  readonly name: string;
  readonly openers: Readonly<Record<Choice, RefObject<HTMLButtonElement | null>>>;
  readonly onAsk: (choice: Choice) => void;
}) {
  return (
    <div className={shared.actions}>
      <Button
        words
        variant="secondary"
        tone="danger"
        size="small"
        ref={props.openers.delete}
        aria-label={copy.deleteLabel(props.name)}
        onClick={() => {
          props.onAsk("delete");
        }}
      >
        {copy.delete}
      </Button>
      <Button
        words
        variant="secondary"
        size="small"
        ref={props.openers.reject}
        aria-label={copy.rejectLabel(props.name)}
        onClick={() => {
          props.onAsk("reject");
        }}
      >
        {copy.reject}
      </Button>
    </div>
  );
}
