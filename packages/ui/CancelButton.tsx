// The way out of a form or a question, and the step back, drawn and said the same on every screen: beside the form's
// own action, outlined and a little narrower than it. In a drawer held open as it sends (./hold-open.ts) they wait.
//
//   <FormActions>
//     <Button variant="primary" size="small" type="submit">{copy.save}</Button>
//     <CancelButton onClick={close} />
//   </FormActions>

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useContext } from "react";
import { Button, type ButtonProps } from "./Button.tsx";
import { Held } from "./hold-open.ts";
import { DISMISS } from "./words.ts";

type DismissProps = Omit<ButtonProps, "variant" | "size" | "narrow" | "className" | "children">;

/** Cancel; `keep` where what is asked is itself a cancelling or a withdrawal, which then reads Keep it. */
export function CancelButton({ keep = false, disabled, ...rest }: DismissProps & { readonly keep?: boolean }) {
  const held = useContext(Held);
  return (
    <Button
      {...rest}
      disabled={held || disabled}
      variant="outline"
      size="small"
      narrow
      icon={keep ? ACTION_ICONS.undo2 : ACTION_ICONS.x}
    >
      {keep ? DISMISS.keep : DISMISS.cancel}
    </Button>
  );
}

/** Back, to the step before, as from a check to the boxes it checks. */
export function BackButton({ disabled, ...rest }: DismissProps) {
  const held = useContext(Held);
  return (
    <Button {...rest} disabled={held || disabled} variant="outline" size="small" narrow icon={ACTION_ICONS.undo2}>
      {DISMISS.back}
    </Button>
  );
}
