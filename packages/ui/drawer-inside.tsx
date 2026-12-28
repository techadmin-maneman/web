// What a drawer's own part (./Drawer.tsx) and a step further in (./DrawerStep.tsx) are both made of: a body that alone
// scrolls, a foot that is the drawer's, a form's or a question's, and the cross. No screen draws one.

import { ICONS } from "@maneman/brand/icons";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Button, type ButtonProps } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Held } from "./hold-open.ts";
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
  /** Gives the foot to a form's own actions (./AddForm.tsx), by its id, and takes them away again. The last has it. */
  readonly take: (form: string) => () => void;
  /** Whose actions are in view, by its form's id: null for the drawer's own, and undefined while a question stands. */
  readonly holder: string | null | undefined;
  /** Stands a question in place of the foot's actions, which wait beneath it; what it gives back puts them back. */
  readonly stand: (question: ReactNode) => () => void;
} | null>(null);

function useFoot() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [asked, setAsked] = useState<ReactNode>(null);
  const [forms, setForms] = useState<readonly string[]>([]);
  const take = useCallback((form: string) => {
    setForms((now) => [...now, form]);
    return () => {
      setForms((now) => now.filter((each) => each !== form));
    };
  }, []);
  const stand = useCallback((question: ReactNode) => {
    setAsked(question);
    return () => {
      setAsked(null);
    };
  }, []);
  const holder = asked === null ? (forms.at(-1) ?? null) : undefined;
  const given = useMemo(() => ({ element, stand, take, holder }), [element, stand, take, holder]);
  return { given, setElement, asked };
}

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
        {props.children}
      </div>
      <div ref={setElement} className={styles.foot} data-panel-foot="">
        <div className={styles.acts} hidden={given.holder !== null}>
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

/** A form's own actions at the foot of the drawer it is in, in place of the drawer's. */
export function FormFoot({ form, children }: { readonly form: string; readonly children: ReactNode }) {
  const foot = useContext(DrawerFoot);
  const take = foot?.take;
  useLayoutEffect(() => take?.(form), [take, form]);
  const element = foot?.element ?? null;
  if (element === null) return null;
  return createPortal(
    <div className={classes(styles.acts, styles.ofForm)} hidden={foot?.holder !== form}>
      {children}
    </div>,
    element,
  );
}

/** What sends a form. It waits while an Undo or any other write is out: a record sent whole would go as it was before. */
export function FormSend(props: Pick<ButtonProps, "form" | "busy" | "disabled" | "icon" | "className" | "children">) {
  const isHeld = useContext(Held);
  return <Button variant="primary" type="submit" settling={isHeld && props.busy !== true} {...props} />;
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
  held ? <span className={styles.crossRoom} /> : <IconButton d={ICONS.cross} label={CLOSE} onClick={onClose} />;
