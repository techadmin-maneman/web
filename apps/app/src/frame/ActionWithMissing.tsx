// A form's one action with what it waits for beneath it (@maneman/ui/Missing; docs/prompts/client-redesign.md, "Copy"):
// disabled while something is missing, which its line says, or while it is held; busy, it keeps the keyboard.

import { Button, type ButtonSize, type ButtonVariant } from "@maneman/ui/Button";
import { describedBy, Missing } from "@maneman/ui/Missing";
import type { ReactNode } from "react";

export function ActionWithMissing(props: {
  /** The line's id, which the page or sheet holds once. */
  readonly id: string;
  /** What is missing, or null once nothing is. */
  readonly missing: string | null;
  readonly children: ReactNode;
  readonly busy?: boolean;
  /** Held for another reason than something missing: the hold run out, or offline. */
  readonly held?: boolean;
  /** Another button's send is on its way: a press does nothing meanwhile, and it keeps its look. */
  readonly settling?: boolean;
  readonly type?: "submit" | "button";
  /** The id of the form it submits, where it stands at a sheet's foot, outside it. */
  readonly form?: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly className?: string | undefined;
  readonly onClick?: () => void;
}) {
  const waiting = props.missing !== null;
  return (
    <>
      <Button
        variant={props.variant ?? "primary"}
        size={props.size ?? "action"}
        className={props.className}
        type={props.type ?? "button"}
        form={props.form}
        disabled={waiting || props.held === true}
        aria-describedby={describedBy(props.id, waiting)}
        busy={props.busy}
        settling={props.settling === true && !waiting && props.held !== true}
        onClick={props.onClick}
      >
        {props.children}
      </Button>
      <Missing id={props.id} what={props.missing} />
    </>
  );
}
