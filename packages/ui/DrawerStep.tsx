// A step further in, in the drawer it stands in: what the drawer shows waits hidden, with all that is typed in it, and the
// step's own head, body and foot stand in its place, with Back at its head. Back shows what was there, at the same place,
// the keyboard on the button that opened it. On a page, with no drawer round it, it is a drawer with no Back.
//
//   {isAdding && <DrawerStep title={copy.addLeave} onBack={close} foot={buttons} onSubmit={send}>...</DrawerStep>}
//
// The cross and Escape close the drawer too, once the step has gone, unless `onClose` says otherwise.

import { useContext, useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Drawer } from "./Drawer.tsx";
import { Body, Cross, StepPlace, useKeptScroll } from "./drawer-inside.tsx";
import styles from "./drawer.module.css";
import { CloseDrawer, useHoldOpen } from "./hold-open.ts";
import { LeaveFirst, useLeaveFirst } from "./leave-first.tsx";
import { PanelHead } from "./PanelHead.tsx";
import { DISMISS } from "./words.ts";

interface DrawerStepProps {
  readonly title: string;
  /** Its title's id, as a drawer's: where what it holds sends the keyboard to it. */
  readonly titleId?: string | undefined;
  /** A line beneath the title, as a drawer's: whose payment it is, and how much. */
  readonly sub?: ReactNode;
  readonly onBack: () => void;
  readonly onClose?: (() => void) | undefined;
  readonly foot?: ReactNode;
  readonly onSubmit?: ComponentProps<"form">["onSubmit"];
  readonly busy?: boolean | undefined;
  /** As a drawer's, where it is one: room on a phone for what a search finds. */
  readonly tall?: boolean | undefined;
  readonly children: ReactNode;
}

/** How many frames a button still off is waited for, as the drawer's work ends a moment after the step goes. */
const FRAMES = 10;

/** The keyboard back to what opened the step, else to the title of what is shown again; left where it has gone since. */
function giveBack(opener: HTMLElement | null, dialog: HTMLElement | null, frames = FRAMES): void {
  requestAnimationFrame(() => {
    if (dialog?.isConnected !== true) return;
    const isFree = () => document.activeElement === document.body || document.activeElement === dialog;
    if (!isFree()) return;
    opener?.focus({ preventScroll: true });
    if (!isFree()) return;
    if (opener?.isConnected === true && frames > 0) {
      giveBack(opener, dialog, frames - 1);
      return;
    }
    const title = dialog.querySelector<HTMLElement>("[data-drawer-part]:not([hidden]) h2");
    if (title !== null) title.tabIndex = -1;
    title?.focus({ preventScroll: true });
  });
}

type Place = NonNullable<ComponentProps<typeof StepPlace>["value"]>;

function InDrawerStep({ place, element, ...props }: DrawerStepProps & { place: Place; element: HTMLElement }) {
  const own = useId();
  const id = props.titleId ?? own;
  const body = useRef<HTMLDivElement>(null);
  const { open, pressed, held, close } = place;
  const isShown = !place.isUnder(id);
  const dismiss = () => {
    props.onBack();
    close();
  };
  const first = useLeaveFirst({ onBack: props.onBack, dismiss: props.onClose ?? dismiss });
  useHoldOpen(props.busy === true);
  useKeptScroll(body, isShown);
  useLayoutEffect(() => {
    const opener = pressed.current;
    const leave = open(id, first);
    if (body.current !== null) body.current.dataset.step = "in";
    const title = document.getElementById(id);
    if (title !== null && body.current?.contains(document.activeElement) !== true) {
      title.tabIndex = -1;
      title.focus({ preventScroll: true });
    }
    return () => {
      leave();
      giveBack(opener, element);
    };
  }, [id, open, first, pressed, element]);
  return createPortal(
    <div
      className={styles.part}
      data-drawer-part={id}
      hidden={!isShown}
      // React hands a form's submit on to the drawer the step is written in, whose own form it is not.
      onSubmit={(event) => {
        event.stopPropagation();
      }}
    >
      <PanelHead
        className={styles.head}
        titleId={id}
        title={props.title}
        sub={props.sub}
        back={{ label: DISMISS.back, held, onBack: first.onBack }}
        cross={<Cross held={held} onClose={first.dismiss} />}
        drag={place.drag}
      />
      <CloseDrawer value={first.onBack}>
        <LeaveFirst value={first.place}>
          <Body body={body} onSubmit={props.onSubmit} foot={props.foot}>
            {props.children}
          </Body>
        </LeaveFirst>
      </CloseDrawer>
    </div>,
    element,
  );
}

export function DrawerStep(props: DrawerStepProps) {
  const place = useContext(StepPlace);
  if (place === null) {
    const { onBack, onClose = onBack, ...rest } = props;
    return <Drawer {...rest} onClose={onClose} />;
  }
  return place.element !== null && <InDrawerStep {...props} place={place} element={place.element} />;
}
