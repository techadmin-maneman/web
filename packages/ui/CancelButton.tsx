// The way out of a form or a question, and the step back, drawn and said the same on every screen: first in its row, in
// words, before the act itself. In a drawer held open as it sends (./hold-open.ts) they wait.
//
//   <FormActions>
//     <CancelButton onClick={close} />
//     <Button type="submit" variant="primary" busyLabel={copy.saving}>{copy.save}</Button>
//   </FormActions>

import { useContext } from "react";
import { Button, type ButtonProps } from "./Button.tsx";
import { CloseDrawer, Held } from "./hold-open.ts";
import { DISMISS } from "./words.ts";

type DismissProps = Omit<ButtonProps, "variant" | "size" | "words" | "icon" | "className" | "children">;

/** Cancel, which closes the drawer it is in unless told what else to do, and is nothing outside one; `keep` where what is asked is itself a cancelling or a withdrawal, which then reads Keep it. */
export function CancelButton({
  keep = false,
  size,
  disabled,
  onClick,
  ...rest
}: DismissProps & {
  readonly keep?: boolean;
  /** Small in a row that is changed where it reads, as the Save beside it is. */
  readonly size?: ButtonProps["size"];
}) {
  const held = useContext(Held);
  const closeDrawer = useContext(CloseDrawer);
  const press = onClick ?? closeDrawer;
  if (press === null) return null;
  return (
    <Button
      {...rest}
      data-leaves=""
      size={size}
      disabled={held || disabled}
      variant="secondary"
      words
      onClick={(event) => {
        press(event);
      }}
    >
      {keep ? DISMISS.keep : DISMISS.cancel}
    </Button>
  );
}

/** Back, to the step before, as from a check to the boxes it checks. */
export function BackButton({ disabled, ...rest }: DismissProps) {
  const held = useContext(Held);
  return (
    <Button {...rest} data-leaves="" disabled={held || disabled} variant="secondary" words>
      {DISMISS.back}
    </Button>
  );
}
