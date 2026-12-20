// A form in a drawer at the page's right: what a row's action opens, titled for its row, or a list's way to make
// something. It is drawn in the page's body, so a table keeps to its rows and no box stands in one.

import { Drawer } from "./Drawer.tsx";
import { createContext, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CLOSE } from "./words.ts";

/** Whether a form stands in a drawer, whose title names it already: its own name is read, not shown. */
export const InDrawer = createContext(false);

export function FormDrawer({
  title,
  titleId,
  sub,
  wide = false,
  onClose,
  busy = false,
  foot,
  children,
}: {
  /** What it acts on: a row's name, "Rohit Malhotra", or what it makes. */
  readonly title: string;
  /** Its title's id, where something in it is named by the title: a table scrolled sideways (TableScroll). */
  readonly titleId?: string;
  /** A line beneath its title: how many it lists, and of which days. */
  readonly sub?: string | undefined;
  /** For a table of many columns (./Drawer.tsx). */
  readonly wide?: boolean;
  readonly onClose: () => void;
  /** While what it sends is on its way, it stays open: neither the cross nor Escape closes it. */
  readonly busy?: boolean;
  /** Its actions, pinned at its foot, where what it holds may run past the window: a long list (./Drawer.tsx). */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const own = useId();
  const id = titleId ?? own;
  return createPortal(
    <Drawer
      titleId={id}
      title={title}
      sub={sub}
      wide={wide}
      close={busy ? null : CLOSE}
      onDismiss={onClose}
      foot={foot}
    >
      <InDrawer value>{children}</InDrawer>
    </Drawer>,
    document.body,
  );
}
