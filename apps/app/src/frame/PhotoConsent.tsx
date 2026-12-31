// The one place the app asks for the client's photographs on the cards they send: the line its notice carries and the
// link to the rest, always, then No at the left and the yes at the right, in their caller's words. It records nothing
// itself, and says yes only for a press on the yes.

import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { ConsentLine } from "@maneman/ui/ConsentLine";
import { Refusal } from "@maneman/ui/Refusal";
import { Sheet } from "@maneman/ui/Sheet";
import { typeLook } from "@maneman/ui/type";
import { usePressed } from "@maneman/ui/usePressed";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import type { ReactNode } from "react";
import { booking, profile } from "../content.ts";
import { noticeUrl } from "../lib/notices.ts";
import styles from "./photo-consent.module.css";

export function PhotoConsent(props: {
  readonly title: string;
  readonly no: string;
  readonly yes: string;
  /** What was pressed is on its way: no way out of the sheet until it is answered. */
  readonly busy: boolean;
  readonly refused: string | null;
  readonly onNo: () => void;
  readonly onYes: () => void;
  /** The cross, Escape, Back and a tap outside, where they are not the No. */
  readonly onLeave?: () => void;
  /** Beneath the line: how the yes is coming along. */
  readonly children?: ReactNode;
}) {
  const pressed = usePressed(props.busy);
  return (
    <Sheet
      title={props.title}
      closeLabel={booking.close}
      held={props.busy}
      onClose={props.onLeave ?? props.onNo}
      foot={
        <ActionBar
          cancel={
            <Button variant="secondary" size="action" inPair {...pressed("no", props.onNo)}>
              {props.no}
            </Button>
          }
        >
          <Button variant="primary" size="action" inPair {...pressed("yes", props.onYes)}>
            {props.yes}
          </Button>
        </ActionBar>
      }
    >
      <p className={typeLook("body", styles.line)}>
        <ConsentLine
          line={{ says: profile.referralCards.line, link: null }}
          href={noticeUrl("photos")}
          more={CLIENT_WORDS.noticeMore}
        />
      </p>
      {props.children}
      {props.refused !== null && <Refusal said={props.refused} className={styles.refused} />}
    </Sheet>
  );
}
