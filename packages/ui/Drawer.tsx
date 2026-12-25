// The ops console's drawer: a Dialog fixed under the header at the page's right, its title in the serif over a rule,
// what the head holds beside it, and the body beneath. A drawer that is one form has the form as its body. Every
// drawer closes the same way: the cross at the head's right, which stays in view as the body scrolls, or Escape.
// Its foot, where it has one, holds its actions at the window's foot however short the body. On a phone it fills
// the window. A value in it changes in place (./EditableRow.tsx), never in a dialog over it. While a write,
// or anything else in it, is on its way it stays open (./hold-open.ts).

import { ICONS } from "@maneman/brand/icons";
import type { ComponentProps, ReactNode } from "react";
import { Dialog } from "./Dialog.tsx";
import { ChangeInDialog } from "./change-in-dialog.ts";
import { classes } from "./classes.ts";
import { IconButton } from "./IconButton.tsx";
import { CloseDrawer, Held, HoldOpen, useHolds } from "./hold-open.ts";
import styles from "./drawer.module.css";
import { typeLook } from "./type.ts";

/** The drawer's frame alone, for a panel that opens where a drawer does but draws its own inside. */
export const drawerFrame = typeLook("body", styles.drawer);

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
  /** Twice as wide at a desk, for a table of many columns; as wide as the window allows short of that. */
  readonly wide?: boolean;
  /** What the head holds at its right, before the cross: a badge. */
  readonly aside?: ReactNode;
  /**
   * What the cross is read as, the app's word for Close; null while the drawer must stay open, as work started above it
   * runs. A write, or work started in it, holds it by itself.
   */
  readonly close: string | null;
  readonly onDismiss: () => void;
  /** Where the body is one form, what its submit does. */
  readonly onSubmit?: ComponentProps<"form">["onSubmit"];
  /** The drawer's actions, and what they will do, pinned at its foot; within the form, where it is one. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}) {
  const [held, hold] = useHolds();
  const close = held ? null : props.close;
  const title = (
    <h2 className={typeLook("section", styles.title)} id={props.titleId}>
      {props.title}
    </h2>
  );
  return (
    <Dialog
      className={classes(typeLook("body", styles.drawer), props.wide === true && styles.wide)}
      labelledBy={props.titleId}
      canClose={close !== null}
      onDismiss={props.onDismiss}
    >
      <HoldOpen value={hold}>
        <div className={styles.head}>
          {props.sub === undefined ? (
            title
          ) : (
            <div>
              {title}
              <p className={typeLook("secondary", styles.sub)}>{props.sub}</p>
            </div>
          )}
          <div className={styles.aside}>
            {props.aside}
            {close === null ? (
              <span className={styles.crossRoom} />
            ) : (
              <IconButton d={ICONS.cross} label={close} onClick={props.onDismiss} />
            )}
          </div>
        </div>
        <Held value={close === null}>
          <CloseDrawer value={props.onDismiss}>
            <Body onSubmit={props.onSubmit} foot={props.foot}>
              <ChangeInDialog.Provider value={false}>{props.children}</ChangeInDialog.Provider>
            </Body>
          </CloseDrawer>
        </Held>
      </HoldOpen>
    </Dialog>
  );
}
