// The ops console's drawer: a panel at the page's right, over a page left in view, headed by its title and one cross
// (./PanelHead.tsx), its body scrolling between that and its foot. A drawer that is one form has the form as its body.
// On a phone it is a sheet: it rises from the foot, and is dragged shut. A step further in is the same drawer, with Back.
//
// The cross, Escape and a phone's Back close it, and so do a press outside and a drag down unless something was typed or
// chosen in it: a dragged one then springs back. While a write, or anything else in it, is on its way none does
// (./hold-open.ts). It is drawn in the page's body, so a table keeps to its rows and no box stands in one.

import { ICONS } from "@maneman/brand/icons";
import {
  createContext,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./Dialog.tsx";
import { ChangeInDialog } from "./change-in-dialog.ts";
import { classes } from "./classes.ts";
import { CloseDrawer, DrawerChanged, Held, HoldOpen, useHolds } from "./hold-open.ts";
import { IconButton } from "./IconButton.tsx";
import { useIsPhone } from "./media.ts";
import { markScrolled, PANEL, PanelHead, useStep } from "./PanelHead.tsx";
import { typeLook } from "./type.ts";
import { useDragShut, type DragHandlers } from "./useDragShut.ts";
import { useReadWithin } from "./useRead.ts";
import { useScrollStop } from "./useScrollStop.ts";
import { CLOSE, DISMISS } from "./words.ts";
import styles from "./drawer.module.css";

/** Whether a form stands in a drawer, whose title names it already: its own name is read, not shown. */
export const InDrawer = createContext(false);

/** The foot of the drawer this is drawn in. Null outside one. */
export const DrawerFoot = createContext<{
  /** Where it is drawn. */
  readonly element: HTMLElement | null;
  /** Stands a question in place of the foot's actions, which wait beneath it; what it gives back puts them back. */
  readonly stand: (question: ReactNode) => () => void;
} | null>(null);

/** What is chosen by a press, where the browser says nothing of a change. */
const CHOICES = '[aria-pressed], [aria-checked], [role="option"]';

/**
 * Whether anything was typed or chosen in the drawer since it opened, what its body listens for to know, and a way to
 * say so.
 */
function useTouched() {
  const touched = useRef(false);
  const touch = useCallback(() => {
    touched.current = true;
  }, []);
  return {
    touch,
    untouched: () => !touched.current,
    listens: {
      onInputCapture: touch,
      onChangeCapture: touch,
      onClickCapture: (event: MouseEvent) => {
        if (event.target instanceof Element && event.target.closest(CHOICES) !== null) touch();
      },
    },
  };
}

function useFoot() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [asked, setAsked] = useState<ReactNode>(null);
  const stand = useCallback((question: ReactNode) => {
    setAsked(question);
    return () => {
      setAsked(null);
    };
  }, []);
  const given = useMemo(() => ({ element, stand }), [element, stand]);
  return { given, setElement, asked };
}

/** What the drawer holds beneath its head: the body, which alone scrolls, and the foot, in the form where it is one. */
export function Body(props: {
  readonly body: RefObject<HTMLDivElement | null>;
  readonly listens?: ReturnType<typeof useTouched>["listens"];
  readonly onSubmit: ComponentProps<"form">["onSubmit"] | undefined;
  readonly foot: ReactNode;
  readonly children: ReactNode;
}) {
  const { given, setElement, asked } = useFoot();
  const inside = (
    <DrawerFoot value={given}>
      <div
        ref={props.body}
        className={classes(PANEL.stepping, styles.body)}
        data-drawer-body=""
        onScroll={(event) => {
          markScrolled(event.currentTarget);
        }}
        {...props.listens}
      >
        {props.children}
      </div>
      <div ref={setElement} className={styles.foot} data-panel-foot="">
        <div className={styles.acts} hidden={asked !== null}>
          {props.foot}
        </div>
        {asked}
      </div>
    </DrawerFoot>
  );
  if (props.onSubmit === undefined) return <div className={styles.footed}>{inside}</div>;
  return (
    <form className={styles.footed} onSubmit={props.onSubmit}>
      {inside}
    </form>
  );
}

const notePressed =
  (pressed: RefObject<HTMLElement | null>) =>
  ({ target }: MouseEvent) => {
    pressed.current = target instanceof Element ? target.closest("button") : null;
  };

interface StepWays {
  readonly onBack: () => void;
  readonly dismiss: () => void;
}

/** What a step further in (./DrawerStep.tsx) is given by the drawer it stands in. Null on a page. */
export const StepPlace = createContext<{
  /** Where it is drawn. */
  readonly element: HTMLElement | null;
  /** Stands it over what is shown; what it gives back takes it away. */
  readonly open: (id: string, ways: RefObject<StepWays>) => () => void;
  /** The step in view, by the id of its title; null for the drawer's own part. */
  readonly shown: string | null;
  /** Whether another step stands over this one. One just drawn is over all, so it can take the keyboard as it comes. */
  readonly isUnder: (id: string) => boolean;
  /** The button last pressed in the drawer. Safari gives one pressed no focus, so it is not asked of the page. */
  readonly pressed: RefObject<HTMLElement | null>;
  readonly close: () => void;
  readonly held: boolean;
  readonly drag: DragHandlers;
} | null>(null);

/** The steps open in a drawer, the last of them in view. */
function useSteps(
  dialog: RefObject<HTMLDialogElement | null>,
  drawer: { readonly close: () => void; readonly held: boolean; readonly drag: DragHandlers },
) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    setElement(dialog.current);
  }, [dialog]);
  const pressed = useRef<HTMLElement>(null);
  const [steps, setSteps] = useState<readonly { readonly id: string; readonly ways: RefObject<StepWays> }[]>([]);
  const [hasStepped, setHasStepped] = useState(false);
  const open = useCallback((id: string, ways: RefObject<StepWays>) => {
    setHasStepped(true);
    setSteps((now) => [...now, { id, ways }]);
    return () => {
      setSteps((now) => now.filter((each) => each.id !== id));
    };
  }, []);
  const top = steps.at(-1)?.ways;
  const isUnder = (id: string) => steps.slice(0, -1).some((each) => each.id === id);
  return { top, hasStepped, place: { ...drawer, element, open, shown: steps.at(-1)?.id ?? null, isUnder, pressed } };
}

/** A press meant for what a step took the place of, or for the step itself as it goes, answers nothing (./useRead.ts). */
function StepRead({ dialog, shown }: { dialog: RefObject<HTMLDialogElement | null>; shown: string | null }) {
  useReadWithin(dialog, shown ?? "");
  return null;
}

/** A part's place down its body, which a browser may lose while it is hidden, put back as it is in view again. */
export function useKeptScroll(body: RefObject<HTMLElement | null>, isShown: boolean): void {
  const last = useRef({ top: 0, isShown });
  useLayoutEffect(() => {
    const at = body.current;
    if (at === null) return undefined;
    if (isShown && !last.current.isShown) {
      at.scrollTop = last.current.top;
      at.dataset.step = "back";
    }
    last.current.isShown = isShown;
    const keep = () => {
      if (isShown) last.current.top = at.scrollTop;
    };
    at.addEventListener("scroll", keep);
    return () => {
      at.removeEventListener("scroll", keep);
    };
  }, [body, isShown]);
}

export interface DrawerProps {
  /** What it acts on, a row's name, or what it makes. */
  readonly title: ReactNode;
  /** Its title's id, where something in it is named by the title: a table scrolled sideways (TableScroll). */
  readonly titleId?: string | undefined;
  /** A line beneath the title: when the visit is, and with whom. */
  readonly sub?: ReactNode;
  /** What the head holds at its right, before the cross: a badge. */
  readonly aside?: ReactNode;
  /** Twice as wide at a desk, for a table of many columns; as wide as the window allows short of that. */
  readonly wide?: boolean | undefined;
  /** Work started above it is on its way: it stays open. A write, or work started in it, holds it by itself. */
  readonly busy?: boolean | undefined;
  /** As tall as it goes on a phone whatever it holds, so a search's box stays put as its results come. */
  readonly tall?: boolean | undefined;
  readonly onClose: () => void;
  /** Where the body is one form, what its submit does. */
  readonly onSubmit?: ComponentProps<"form">["onSubmit"];
  /** Where this is a step in, what Back at its head does. The cross still closes. */
  readonly onBack?: (() => void) | undefined;
  /** The drawer's actions, and what they will do, in view at its foot; within the form, where it is one. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}

/** Its room while the drawer must stay open, so the head and what it holds stand where they stood. */
export const Cross = ({ held, onClose }: { readonly held: boolean; readonly onClose: () => void }) =>
  held ? <span className={styles.crossRoom} /> : <IconButton d={ICONS.cross} label={CLOSE} onClick={onClose} />;

function Panel(props: DrawerProps) {
  const own = useId();
  const titleId = props.titleId ?? own;
  const { onClose, onBack } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const isPhone = useIsPhone();
  const [holds, hold] = useHolds();
  const held = holds || props.busy === true;
  const { touch, untouched, listens } = useTouched();
  const dragged = () => {
    if (untouched()) onClose();
  };
  const drag = useDragShut(dialog, isPhone && !held ? dragged : null);
  const { top, hasStepped, place } = useSteps(dialog, { close: onClose, held, drag });
  useKeptScroll(body, top === undefined);
  useStep(body, titleId, typeof props.title === "string" ? props.title : titleId, onBack !== undefined);
  useScrollStop(body, titleId);
  return (
    <Dialog
      ref={dialog}
      className={classes(
        PANEL.moving,
        typeLook("body", styles.drawer),
        props.wide === true && styles.wide,
        props.tall === true && styles.tall,
      )}
      labelledBy={place.shown ?? titleId}
      canClose={!held}
      onDismiss={
        top === undefined
          ? onClose
          : () => {
              top.current.dismiss();
            }
      }
      onBack={
        top === undefined
          ? onBack
          : () => {
              top.current.onBack();
            }
      }
      inHistory={isPhone}
      outside={untouched}
    >
      <HoldOpen value={hold}>
        {hasStepped && <StepRead dialog={dialog} shown={place.shown} />}
        <div
          className={styles.part}
          data-drawer-part=""
          hidden={top !== undefined}
          onClickCapture={notePressed(place.pressed)}
        >
          <StepPlace value={place}>
            <PanelHead
              className={styles.head}
              titleId={titleId}
              title={props.title}
              sub={props.sub}
              aside={props.aside}
              back={onBack === undefined ? undefined : { label: DISMISS.back, held, onBack }}
              cross={<Cross held={held} onClose={onClose} />}
              drag={drag}
            />
            <Held value={held}>
              <CloseDrawer value={onClose}>
                <DrawerChanged value={touch}>
                  <Body body={body} listens={listens} onSubmit={props.onSubmit} foot={props.foot}>
                    <ChangeInDialog.Provider value={false}>{props.children}</ChangeInDialog.Provider>
                  </Body>
                </DrawerChanged>
              </CloseDrawer>
            </Held>
          </StepPlace>
        </div>
      </HoldOpen>
    </Dialog>
  );
}

export function Drawer(props: DrawerProps) {
  return createPortal(
    <InDrawer value>
      <Panel {...props} />
    </InDrawer>,
    document.body,
  );
}
