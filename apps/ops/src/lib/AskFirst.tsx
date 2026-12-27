// The question asked before an act that spends money, stops stock or cannot be undone: a right drawer titled with what
// is asked, a line or two of what it covers, and at its foot the way out, then the act in its own words. A refusal is
// said above the buttons, the drawer left open. The page's own button only opens it.

import { Button } from "@maneman/ui/Button";
import { BackButton, CancelButton } from "@maneman/ui/CancelButton";
import { Drawer } from "@maneman/ui/Drawer";
import { Refusal } from "@maneman/ui/Refusal";
import { useReadWithin } from "@maneman/ui/useRead";
import { useRef, type ReactNode } from "react";
import styles from "./ask-first.module.css";

interface Act {
  /** What it does, with the sum, the order, the lot or the month: "Approve Rs. 2,548.80". */
  readonly act: string;
  /** Red, where it stops or destroys something. */
  readonly destructive?: boolean;
  readonly busy: boolean;
  /** While what the question covers is still being read. */
  readonly waits?: boolean;
  readonly refusal: string | null;
  readonly onAct: () => void;
}

/** The question's foot; `onBack` where it is a drawer's second step, so its way out is the step before. */
export function AskFoot(props: Act & ({ readonly onClose: () => void } | { readonly onBack: () => void })) {
  // A second tap on what asked is no answer, wherever the act comes to stand.
  const acts = useRef<HTMLDivElement>(null);
  useReadWithin(acts, props.act);
  return (
    <>
      {props.refusal !== null && <Refusal className={styles.refusal} said={props.refusal} />}
      <div ref={acts} className={styles.acts}>
        {"onBack" in props ? (
          <BackButton disabled={props.busy} onClick={props.onBack} />
        ) : (
          <CancelButton disabled={props.busy} onClick={props.onClose} />
        )}
        <Button
          variant={props.destructive === true ? "destructive" : "primary"}
          busy={props.busy}
          disabled={props.waits === true}
          onClick={props.onAct}
        >
          {props.act}
        </Button>
      </div>
    </>
  );
}

export function AskFirst({
  title,
  children,
  ...foot
}: Act & {
  /** "Approve PO-0012?" */
  readonly title: string;
  readonly onClose: () => void;
  /** What it covers, in a line or two (@maneman/ui/Note). */
  readonly children: ReactNode;
}) {
  return (
    <Drawer title={title} busy={foot.busy} foot={<AskFoot {...foot} />} onClose={foot.onClose}>
      {children}
    </Drawer>
  );
}
