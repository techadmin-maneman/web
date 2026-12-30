// The one question before a pincode is marked live, from either tab of Areas: who it messages, what they get, and
// the press that sends it. Nothing is sent before that press
// (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).

import { CancelButton } from "@maneman/ui/CancelButton";
import { ConfirmSheet, type QuestionProps } from "@maneman/ui/ConfirmSheet";
import { Drawer } from "@maneman/ui/Drawer";
import { MessagePreview } from "@maneman/ui/MessagePreview";
import { type ReactNode } from "react";
import { BOOKING_URL } from "../content.ts";
import { areas } from "../content/areas.ts";
import { typeLook } from "@maneman/ui/type";
import shared from "./areas.module.css";
import styles from "./launch-panel.module.css";

const copy = areas.launch;
const bookingUrl = BOOKING_URL[import.meta.env.MM_ENV];

interface Props extends Pick<QuestionProps, "busy" | "refused" | "press"> {
  /** Its title, which names what goes live. */
  readonly label: string;
  /** How many people it messages. */
  readonly alerts: number;
  /** The area the message names; null for a message about several pincodes, each named its own. */
  readonly area: string | null;
  /** One line a pincode, where it marks several live. */
  readonly lines?: readonly string[];
  /** What the press says; null where there is nobody to message and nothing to mark live. */
  readonly sendLabel: string | null;
  readonly note: string | null;
  /** Null once sent, or why it was refused, where the caller does not say either in `busy` and `refused`. */
  readonly onSend: QuestionProps["onYes"];
  readonly onCancel: () => void;
  /** What stands between how many it messages and the message: a pincode's figures, its launch date. */
  readonly children?: ReactNode;
}

export function LaunchPanel(props: Props) {
  const { label, alerts, area, lines, sendLabel, note, onSend, onCancel, ...sent } = props;
  const words = (
    <>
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
      {note !== null && <p className={typeLook("body", shared.note)}>{note}</p>}
    </>
  );
  if (sendLabel === null) {
    return (
      <Drawer title={label} onClose={onCancel} foot={<CancelButton onClick={onCancel} />}>
        {words}
      </Drawer>
    );
  }
  return (
    <ConfirmSheet
      act="area.serve"
      title={label}
      yes={sendLabel}
      sending={copy.sending}
      onYes={onSend}
      onNo={onCancel}
      {...sent}
    >
      {words}
    </ConfirmSheet>
  );
}
