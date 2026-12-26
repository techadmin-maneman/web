// A button that opens its form in a drawer beside the page, which closes once the form is done or put aside: a list's
// way to add to it, from the head of its panel, or to narrow it. The form is never left open under the list.
//
//   <Panel title={copy.title} actions={<DrawerButton label={copy.add}>{(close) => <XForm onSaved={close} />}</DrawerButton>}>

import { Button, type ButtonProps } from "./Button.tsx";
import { Drawer } from "./Drawer.tsx";
import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { InDrawer } from "./FormDrawer.tsx";
import { CLOSE } from "./words.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

export function DrawerButton({
  label,
  title = label,
  icon,
  variant = "secondary",
  size,
  words,
  chosen,
  waitsFor = null,
  children,
}: {
  /** The button's words: "Add a supplier". */
  readonly label: string;
  /** Its look: `primary` where it is the page's one main act. */
  readonly variant?: ButtonProps["variant"];
  readonly size?: ButtonProps["size"];
  /** In words in the console too, for an act no icon says. */
  readonly words?: boolean;
  /** What it opens is in use, as a list's filters are: filled, and still its icon. */
  readonly chosen?: boolean | undefined;
  /** The drawer's title, the button's words unless it says otherwise. */
  readonly title?: string;
  /** Its icon, from @maneman/brand/action-icons: in the console a button that is not the page's main one is its icon. */
  readonly icon?: string;
  /** What it waits for, where it cannot open yet: it stays in view, and says this beside its name. */
  readonly waitsFor?: string | null;
  readonly children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const whyId = useId();
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus());
  };
  return (
    <>
      <Button
        variant={variant}
        size={size}
        words={words}
        chosen={chosen}
        icon={icon}
        ref={button}
        aria-haspopup="dialog"
        disabled={waitsFor !== null}
        aria-describedby={waitsFor === null ? undefined : whyId}
        onClick={() => {
          setOpen(true);
        }}
      >
        {label}
      </Button>
      {waitsFor !== null && <VisuallyHidden id={whyId}>{waitsFor}</VisuallyHidden>}
      {open &&
        createPortal(
          <Drawer titleId={id} title={title} close={CLOSE} onDismiss={close}>
            <InDrawer value>{children(close)}</InDrawer>
          </Drawer>,
          document.body,
        )}
    </>
  );
}
