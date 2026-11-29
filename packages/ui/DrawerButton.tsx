// A button that opens its form in a drawer beside the page, which closes once the form is done or put aside: a list's
// way to add to it, from the head of its panel, or to narrow it. The form is never left open under the list.
//
//   <Panel title={copy.title} actions={<DrawerButton label={copy.add}>{(close) => <XForm onSaved={close} />}</DrawerButton>}>

import { Button } from "./Button.tsx";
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
  primary = false,
  waitsFor = null,
  children,
}: {
  /** The button's words: "Add a supplier". */
  readonly label: string;
  /** Filled, as the page's one main action is. */
  readonly primary?: boolean;
  /** The drawer's title, the button's words unless it says otherwise. */
  readonly title?: string;
  /** Its icon, from @maneman/brand/action-icons: in the console it is drawn alone, its words its name. */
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
        variant={primary ? "primary" : "outline"}
        size="small"
        icon={icon}
        ref={button}
        aria-expanded={open}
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
