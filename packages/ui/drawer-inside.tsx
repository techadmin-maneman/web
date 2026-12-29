// What a drawer's own part (./Drawer.tsx) and a step further in (./DrawerStep.tsx) are both made of: a body that alone
// scrolls, a foot that is the drawer's, a form's (./ActionBar.tsx) or a question's, and the cross. No screen draws one.

import { ICONS } from "@maneman/brand/icons";
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { BarPlace } from "./bar-place.ts";
import { classes } from "./classes.ts";
import { barLook, withinLook } from "./form-bar.tsx";
import { IconButton } from "./IconButton.tsx";
import type { touches, Ways } from "./leave-first.tsx";
import { markScrolled, PANEL } from "./PanelHead.tsx";
import type { DragHandlers } from "./useDragShut.ts";
import { CLOSE } from "./words.ts";
import styles from "./drawer.module.css";

/** The foot of the drawer this is drawn in. Null outside one. */
export const DrawerFoot = createContext<{
  /** Where it is drawn. */
  readonly element: HTMLElement | null;
  /** Gives the foot to a form's bar, by an id of its own, and takes it away again. The last has it. */
  readonly take: (bar: string) => () => void;
  /** The bars that have it, the last in view: none for the drawer's own actions, undefined while a question stands. */
  readonly bars: readonly string[] | undefined;
  /** Stands a question in place of the foot's actions, which wait beneath it; what it gives back puts them back. */
  readonly stand: (question: ReactNode) => () => void;
} | null>(null);

function useFoot() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [asked, setAsked] = useState<ReactNode>(null);
  const [taken, setTaken] = useState<readonly string[]>([]);
  const take = useCallback((bar: string) => {
    setTaken((now) => [...now, bar]);
    return () => {
      setTaken((now) => now.filter((each) => each !== bar));
    };
  }, []);
  const stand = useCallback((question: ReactNode) => {
    setAsked(question);
    return () => {
      setAsked(null);
    };
  }, []);
  const bars = asked === null ? taken : undefined;
  const given = useMemo(() => ({ element, stand, take, bars }), [element, stand, take, bars]);
  return { given, setElement, asked };
}

const WithinFoot = ({ children }: { readonly children: ReactNode }) => <div className={withinLook}>{children}</div>;

/** What the drawer holds beneath its head: the body, which alone scrolls, and the foot, in the form where it is one. */
export function Body(props: {
  readonly body: RefObject<HTMLDivElement | null>;
  readonly listens?: ReturnType<typeof touches>;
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
        <BarPlace value={InFoot}>{props.children}</BarPlace>
      </div>
      <div ref={setElement} className={styles.foot} data-panel-foot="">
        <div className={styles.acts} hidden={given.bars?.length !== 0}>
          <BarPlace value={WithinFoot}>{props.foot}</BarPlace>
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

/**
 * A form's bar at the foot of the drawer it is in, in place of the drawer's own actions. The foot is outside the form, so
 * a mark stays where the bar is written: by it the form is found, and named on each button that sends it.
 */
function InFoot({ children }: { readonly children: ReactNode }) {
  const id = useId();
  const foot = useContext(DrawerFoot);
  const written = useRef<HTMLSpanElement>(null);
  const drawn = useRef<HTMLDivElement>(null);
  const take = foot?.take;
  useLayoutEffect(() => take?.(id), [take, id]);
  // After every drawing, as its buttons may be others each time.
  useLayoutEffect(() => {
    const form = written.current?.closest("form") ?? null;
    if (form === null) return;
    if (form.id === "") form.id = id;
    drawn.current?.querySelectorAll('[type="submit"]').forEach((button) => {
      button.setAttribute("form", form.id);
    });
  });
  // What the form was refused for stands just above its bar, as each is written, and that may be far from this foot: one
  // newly drawn is brought into view.
  const refusal = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const above = written.current?.previousElementSibling ?? null;
    const now = above !== null && above.querySelector('[role="alert"]') !== null ? above : null;
    if (now !== refusal.current) now?.scrollIntoView({ block: "nearest" });
    refusal.current = now;
  });
  const bars = foot?.bars;
  // One not yet in the list is just drawn and has the foot: hidden till it is, it could not be given the keyboard.
  const isUnder = bars === undefined || (bars.includes(id) && bars.at(-1) !== id);
  const element = foot?.element ?? null;
  return (
    <>
      <span ref={written} hidden />
      {element !== null &&
        createPortal(
          <div ref={drawn} className={classes(styles.ofForm, barLook)} hidden={isUnder}>
            {children}
          </div>,
          element,
        )}
    </>
  );
}

/** What a step further in (./DrawerStep.tsx) is given by the drawer it stands in. Null on a page. */
export const StepPlace = createContext<{
  /** Where it is drawn. */
  readonly element: HTMLElement | null;
  /** Stands it over what is shown; what it gives back takes it away. */
  readonly open: (id: string, ways: Ways) => () => void;
  /** The step in view, by the id of its title; null for the drawer's own part. */
  readonly shown: string | null;
  /** Whether another step stands over this one. One just drawn is over all, so it can take the keyboard as it comes. */
  readonly isUnder: (id: string) => boolean;
  /** The step over all as this is asked, "" for none: one that has just gone may still be drawn over. */
  readonly over: () => string;
  /** The button last pressed in the drawer. Safari gives one pressed no focus, so it is not asked of the page. */
  readonly pressed: RefObject<HTMLElement | null>;
  readonly close: () => void;
  readonly held: boolean;
  readonly drag: DragHandlers;
} | null>(null);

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

/** Its room while the drawer must stay open, so the head and what it holds stand where they stood. */
export const Cross = ({ held, onClose }: { readonly held: boolean; readonly onClose: () => void }) =>
  held ? (
    <span className={styles.crossRoom} />
  ) : (
    <IconButton d={ICONS.cross} label={CLOSE} onClick={onClose} data-leaves="" />
  );
