// The one panel that marks a pincode live, from either tab of Areas: who it messages, what they get, and
// the press that sends it. Nothing is sent before that press
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { Toast } from "@maneman/ui/Toast";
import { CancelButton } from "@maneman/ui/CancelButton";
import { capsLook } from "@maneman/ui/Caps";
import { Button } from "@maneman/ui/Button";
import { type ReactNode } from "react";
import { areas, BOOKING_URL } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./areas.module.css";
import styles from "./launch-panel.module.css";
import { Refusal } from "@maneman/ui/Refusal";

const copy = areas.launch;
const bookingUrl = BOOKING_URL[import.meta.env.MM_ENV];

interface Props {
  /** The panel's head, which names it. */
  readonly label: string;
  /** How many people it messages. */
  readonly alerts: number;
  /** The area the message names; null for a message about several pincodes, each named its own. */
  readonly area: string | null;
  /** One line a pincode, where it marks several live. */
  readonly lines?: readonly string[];
  /** What the press says; null where there is nobody to message and nothing to mark live. */
  readonly sendLabel: string | null;
  /** Whether the press may go ahead: a box the panel holds may still be empty. */
  readonly ready?: boolean;
  readonly sending: boolean;
  /** What the press did, once it is done. */
  readonly done: string | null;
  readonly error: string | null;
  readonly note: string | null;
  readonly onSend: () => void;
  readonly onCancel: () => void;
  /** What stands between the title and the message: a pincode's figures, its launch date. */
  readonly children?: ReactNode;
}

export function LaunchPanel(props: Props) {
  const { label, alerts, area, lines, sendLabel, ready = true, sending, done, error, note, onSend, onCancel } = props;
  const panel = useFocusOnMount<HTMLElement>();
  // It opens beneath a list, so it is brought into view and read from its head.
  return (
    <section className={shared.launch} aria-labelledby="launch" ref={panel} tabIndex={-1}>
      <p className={capsLook(typeLook("body", shared.launchLabel))} id="launch">
        {label}
      </p>
      <p className={typeLook("section", shared.launchTitle)}>{copy.title(alerts)}</p>
      {lines !== undefined && (
        <ul className={typeLook("body", styles.lines)}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {props.children}
      <MessagePreview>{copy.message(area ?? copy.eachArea, bookingUrl)}</MessagePreview>
      {done !== null && <Toast>{done}</Toast>}
      {done === null && (
        <div className={shared.actions}>
          {sendLabel !== null && (
            <Button
              icon={ACTION_ICONS.send}
              variant="primary"
              size="small"
              disabled={sending || !ready}
              onClick={onSend}
            >
              {sending ? copy.sending : sendLabel}
            </Button>
          )}
          <CancelButton disabled={sending} onClick={onCancel} />
        </div>
      )}
      {error !== null && <Refusal className={shared.error} said={error} />}
      {note !== null && <p className={typeLook("body", shared.note)}>{note}</p>}
    </section>
  );
}
