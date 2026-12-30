// The foot of the question a recall asks as its drawer's second step: the way back to the step before, then the act in
// its own words. A refusal is said above the buttons, the drawer left open.

import { Button } from "@maneman/ui/Button";
import { BackButton } from "@maneman/ui/CancelButton";
import { Refusal } from "@maneman/ui/Refusal";
import { useReadWithin } from "@maneman/ui/useRead";
import { useRef } from "react";
import styles from "./ask-first.module.css";

export function AskFoot(props: {
  /** What it does, with the lot: "Recall LOT-7". */
  readonly act: string;
  /** Red, where it stops or destroys something. */
  readonly destructive?: boolean;
  readonly busy: boolean;
  readonly refusal: string | null;
  readonly onAct: () => void;
  readonly onBack: () => void;
}) {
  // A second tap on what asked is no answer, wherever the act comes to stand.
  const acts = useRef<HTMLDivElement>(null);
  useReadWithin(acts, props.act);
  return (
    <>
      {props.refusal !== null && <Refusal className={styles.refusal} said={props.refusal} />}
      <div ref={acts} className={styles.acts}>
        <BackButton disabled={props.busy} onClick={props.onBack} />
        <Button
          variant={props.destructive === true ? "destructive" : "primary"}
          busy={props.busy}
          onClick={props.onAct}
        >
          {props.act}
        </Button>
      </div>
    </>
  );
}
