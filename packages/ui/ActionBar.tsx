// The one bar of actions, a form's or a screen's: its way out first, its main act last, whatever order they are given in.
// It stands at the foot of the screen, under a hairline and clear of a phone's home bar, or where what it is in says
// (./bar-place.ts): in a drawer at the drawer's foot, on a page of the console at the form's end. A button that cannot be
// used yet in the technician's app has one line above it saying what is missing, which describes it to a screen reader.
//
//   <ActionBar cancel={<CancelButton onClick={close} />}>
//     <Button type="submit" variant="primary" busyLabel={copy.saving}>{copy.save}</Button>
//   </ActionBar>

import { useContext, useId, type ReactNode } from "react";
import { BarPlace } from "./bar-place.ts";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./action-bar.module.css";

export function ActionBar({
  cancel,
  danger,
  second,
  helper,
  className,
  children,
}: {
  /** The way out, or No: Cancel, Back, Reject. */
  readonly cancel?: ReactNode;
  /** What takes away what the form is about: Withdraw. */
  readonly danger?: ReactNode;
  /** Any other act, or several. */
  readonly second?: ReactNode;
  /** What is missing before the action can be taken; none once it can. */
  readonly helper?: ReactNode;
  readonly className?: string | undefined;
  /** The main act; given the helper's id, which describes it. */
  readonly children: ReactNode | ((helperId: string | undefined) => ReactNode);
}) {
  const id = useId();
  const Place = useContext(BarPlace);
  // `helper={left > 0 && words.left(left)}` gives false once nothing is missing: no line then, and nothing described.
  const helperId = helper === undefined || helper === null || helper === false || helper === "" ? undefined : id;
  const acts = (
    <>
      {cancel}
      {danger}
      {second}
      {typeof children === "function" ? children(helperId) : children}
    </>
  );
  if (Place !== null) return <Place>{acts}</Place>;
  return (
    <div className={classes(styles.bar, className)} data-page-foot="">
      {helperId !== undefined && (
        <p className={typeLook("secondary", styles.helper)} id={helperId}>
          {helper}
        </p>
      )}
      <div className={styles.actions}>{acts}</div>
    </div>
  );
}
