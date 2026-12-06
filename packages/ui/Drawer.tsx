// The ops console's drawer: a Dialog fixed under the header at the page's right, its title in the serif over a rule,
// what the head holds beside it, and the body beneath. A drawer that is one form has the form as its body. Every
// drawer closes the same way: the cross at the head's right, which stays in view as the body scrolls, or Escape.
// Its foot, where it has one, holds its actions at the window's foot however short the body. On a phone it fills
// the window. A value in it changes in place (./EditableRow.tsx), never in a dialog over it.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import type { ComponentProps, ReactNode } from "react";
import { Dialog } from "./Dialog.tsx";
import { ChangeInDialog } from "./change-in-dialog.ts";
import { IconButton } from "./IconButton.tsx";
import styles from "./drawer.module.css";
import { typeLook } from "./type.ts";
import { useGlyph } from "./icon-actions.ts";

/** The drawer's frame alone, for a panel that opens where a drawer does but draws its own inside. */
export const drawerFrame = styles.drawer;

/**
 * What the drawer holds beneath its head: the body, a form where it is one, and the foot after it, which with the body
 * fills the drawer, so the foot sits at the window's foot.
 */
function Body({
  onSubmit,
  foot,
  children,
}: {
  readonly onSubmit: ComponentProps<"form">["onSubmit"] | undefined;
  readonly foot: ReactNode;
  readonly children: ReactNode;
}) {
  if (foot === undefined) {
    if (onSubmit === undefined)
      return (
        <div className={styles.body} data-drawer-body="">
          {children}
        </div>
      );
    return (
      <form className={styles.body} onSubmit={onSubmit} data-drawer-body="">
        {children}
      </form>
    );
  }
  const inside = (
    <>
      <div className={styles.body} data-drawer-body="">
        {children}
      </div>
      <div className={styles.foot}>{foot}</div>
    </>
  );
  if (onSubmit === undefined) return <div className={styles.footed}>{inside}</div>;
  return (
    <form className={styles.footed} onSubmit={onSubmit}>
      {inside}
    </form>
  );
}

export function Drawer(props: {
  readonly titleId: string;
  readonly title: ReactNode;
  /** A line beneath the title: when the visit is, and with whom. */
  readonly sub?: ReactNode;
  /** What the head holds at its right, before the cross: a badge. */
  readonly aside?: ReactNode;
  /** What the cross is read as, the app's word for Close; null while the drawer must stay open, as a send runs. */
  readonly close: string | null;
  readonly onDismiss: () => void;
  /** Where the body is one form, what its submit does. */
  readonly onSubmit?: ComponentProps<"form">["onSubmit"];
  /** The drawer's actions, and what they will do, pinned at its foot; within the form, where it is one. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const cross = useGlyph(ICONS.cross, ACTION_ICONS.x);
  const title = (
    <h2 className={typeLook("title-3", styles.title)} id={props.titleId}>
      {props.title}
    </h2>
  );
  return (
    <Dialog
      className={styles.drawer}
      labelledBy={props.titleId}
      canClose={props.close !== null}
      onDismiss={props.onDismiss}
    >
      <div className={styles.head}>
        {props.sub === undefined ? (
          title
        ) : (
          <div>
            {title}
            <p className={styles.sub}>{props.sub}</p>
          </div>
        )}
        <div className={styles.aside}>
          {props.aside}
          {props.close === null ? (
            <span className={styles.crossRoom} />
          ) : (
            <IconButton d={cross} size="md" label={props.close} onClick={props.onDismiss} />
          )}
        </div>
      </div>
      <Body onSubmit={props.onSubmit} foot={props.foot}>
        <ChangeInDialog.Provider value={false}>{props.children}</ChangeInDialog.Provider>
      </Body>
    </Dialog>
  );
}
