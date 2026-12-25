// The way out of a form or a question, and the step back, drawn and said the same on every screen: first in its row, in
// words, before the act itself. In a drawer held open as it sends (./hold-open.ts) they wait.
//
//   <FormActions>
//     <CancelButton onClick={close} />
//     <Button type="submit" variant="primary" busyLabel={copy.saving}>{copy.save}</Button>
//   </FormActions>

import { useContext } from "react";
import { Button, type ButtonProps } from "./Button.tsx";
import { Held } from "./hold-open.ts";
import { DISMISS } from "./words.ts";

type DismissProps = Omit<ButtonProps, "variant" | "size" | "words" | "icon" | "className" | "children">;

/** Cancel; `keep` where what is asked is itself a cancelling or a withdrawal, which then reads Keep it. */
export function CancelButton({ keep = false, disabled, ...rest }: DismissProps & { readonly keep?: boolean }) {
  const held = useContext(Held);
  return (
    <Button {...rest} disabled={held || disabled} variant="secondary" words>
      {keep ? DISMISS.keep : DISMISS.cancel}
    </Button>
  );
}

/** Back, to the step before, as from a check to the boxes it checks. */
export function BackButton({ disabled, ...rest }: DismissProps) {
  const held = useContext(Held);
  return (
    <Button {...rest} disabled={held || disabled} variant="secondary" words>
      {DISMISS.back}
    </Button>
  );
}
