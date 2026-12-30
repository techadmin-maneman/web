// Where the console asks its one question (./ConfirmSheet.tsx), named in its QuestionPlace (./question-place.ts). In a drawer already open
// the question stands at the end of its body, and its two answers take the foot's place until it is answered; with none
// open it opens one, titled by the question. One that is a `step` stands in place of what the open drawer shows, drawn as
// the drawer it would open, with Back.

import { useContext, useEffect, useId, useLayoutEffect, useRef, type ContextType, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Drawer } from "./Drawer.tsx";
import { DrawerFoot, StepPlace } from "./drawer-inside.tsx";
import { DrawerStep } from "./DrawerStep.tsx";
import { partOf } from "./drawer-part.ts";
import { CHANGED, DrawerChanged } from "./hold-open.ts";
import { useIsPhone } from "./media.ts";
import type { PlacedQuestion } from "./question-place.ts";
import { enterSheet } from "./sheetHistory.ts";
import { typeLook } from "./type.ts";
import { topmost } from "./useModal.ts";
import { useReadWithin } from "./useRead.ts";
import styles from "./question-drawer.module.css";

/** Its answers in a drawer's foot, read with the question they answer. */
const Answers = ({ asked, titleId, wordsId }: { asked: PlacedQuestion; titleId: string; wordsId: string }) => (
  <div
    className={styles.answers}
    role="group"
    aria-labelledby={titleId}
    aria-describedby={asked.words === null ? undefined : wordsId}
  >
    {asked.answers("control")}
  </div>
);

/** A question standing in a drawer's body. */
const QUESTION = "[data-question]";

/** What a press on the drawer around the question would do: close it, by its cross, its Back or the page outside it. */
function wouldLeave(at: EventTarget | null, dialog: Element): boolean {
  if (at === dialog) return true;
  return at instanceof Element && dialog.contains(at) && at.closest("[data-panel-head] button") !== null;
}

/** Whether a finger is put down on what the drawer is dragged shut by. */
function wouldDrag(at: EventTarget | null, foot: Element): boolean {
  const grip = partOf(foot)?.querySelector("[data-panel-head]")?.parentElement;
  return at instanceof Element && grip?.contains(at) === true && at.closest("button") === null;
}

/** The question as it is drawn now, for what is heard long after it opened. */
function useNow(asked: PlacedQuestion): RefObject<PlacedQuestion> {
  const now = useRef(asked);
  useLayoutEffect(() => {
    now.current = asked;
  });
  return now;
}

/** No, unless its act is on its way. */
function sayNo(now: RefObject<PlacedQuestion>): void {
  if (!now.current.held) now.current.onNo();
}

/** The questions standing at each drawer's foot: one asked after another is that other's No, so one stands at a time. */
const STANDING = new WeakMap<HTMLElement, Set<RefObject<PlacedQuestion>>>();

/**
 * Stands a question at the foot; what it gives back takes it away, and says whether it was the last. It is over at once,
 * null, where another's act is on its way, which nothing can be asked over, or where it is drawn late, as this part was
 * still loading when it was asked, and another asked since stands.
 */
function standAt(foot: HTMLElement, now: RefObject<PlacedQuestion>): (() => boolean) | null {
  const standing = STANDING.get(foot) ?? new Set();
  STANDING.set(foot, standing);
  if ([...standing].some(({ current }) => current.held || current.nth > now.current.nth)) {
    sayNo(now);
    return null;
  }
  for (const other of standing) sayNo(other);
  standing.add(now);
  return () => {
    standing.delete(now);
    return standing.size === 0;
  };
}

/** Back is No, at every width: a desk's Back would otherwise leave the page with the question on it. */
function useBackIsNo(now: RefObject<PlacedQuestion>, isHeard = true): void {
  useEffect(
    () =>
      isHeard
        ? enterSheet(
            () => {
              sayNo(now);
            },
            () => now.current.held,
          )
        : undefined,
    [now, isHeard],
  );
}

/**
 * While a question stands in an open drawer the ways out of the drawer answer it with No, and the drawer stays; a press
 * outside and a drag do nothing, and its form is not sent. A form of the body's own, a row's or another act's, is No
 * to it and goes, unless its act is on its way. So is any change to a box behind it, typed or told (DrawerChanged): what
 * is sent is what was asked. Heard before the drawer hears them.
 */
function useWaysAreNo(foot: HTMLElement, now: RefObject<PlacedQuestion>): void {
  useEffect(() => {
    const dialog = foot.closest("dialog");
    if (dialog === null) return undefined;
    const answer = () => {
      sayNo(now);
    };
    const kept = (is: (event: Event) => boolean, then?: () => void) => (event: Event) => {
      if (topmost() !== dialog || !is(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      then?.();
    };
    const listens = {
      cancel: kept(({ target }) => target === dialog, answer),
      click: (event: Event) => {
        kept(({ target }) => wouldLeave(target, dialog), event.target === dialog ? undefined : answer)(event);
      },
      pointerdown: (event: Event) => {
        if (topmost() === dialog && wouldDrag(event.target, foot)) event.stopImmediatePropagation();
      },
      submit: (event: Event) => {
        const { target } = event;
        if (topmost() !== dialog || !(target instanceof Node) || !dialog.contains(target)) return;
        kept(() => target.contains(foot) || now.current.held)(event);
        if (!event.defaultPrevented) answer();
      },
      input: ({ target }: Event) => {
        const isBehind = target instanceof Element && dialog.contains(target) && target.closest(QUESTION) === null;
        if (isBehind) answer();
      },
      [CHANGED]: ({ target }: Event) => {
        if (target === dialog) answer();
      },
    };
    for (const [type, listener] of Object.entries(listens)) window.addEventListener(type, listener, { capture: true });
    return () => {
      for (const [type, listener] of Object.entries(listens)) {
        window.removeEventListener(type, listener, { capture: true });
      }
    };
  }, [foot, now]);
}

/** The keyboard back to what asked, once the foot's own buttons are there again. */
function giveBack(to: Element | null, dialog: Element | null): void {
  requestAnimationFrame(() => {
    if (dialog?.isConnected !== true || topmost() !== dialog) return;
    const { activeElement: at, body } = document;
    if (at !== null && at !== body) return;
    if (to instanceof HTMLElement && to.isConnected) to.focus({ preventScroll: true });
    if (document.activeElement === body && dialog instanceof HTMLElement) dialog.focus({ preventScroll: true });
  });
}

type Foot = NonNullable<ContextType<typeof DrawerFoot>>;

function InOpenDrawer({
  element,
  stand,
  ...asked
}: PlacedQuestion & { readonly element: HTMLElement; readonly stand: Foot["stand"] }) {
  const { safe, held } = asked;
  const id = useId();
  const block = useRef<HTMLDivElement>(null);
  const now = useNow(asked);
  useReadWithin(safe, asked.title);
  useWaysAreNo(element, now);
  useBackIsNo(now);
  useLayoutEffect(() => {
    const leave = standAt(element, now);
    if (leave === null) return undefined;
    const was = document.activeElement;
    // Its answers are drawn in the foot from here, so they are as current as it is; the foot's own only step aside.
    const back = stand("");
    block.current?.scrollIntoView({ block: "nearest" });
    safe.current?.focus({ preventScroll: true });
    return () => {
      if (leave()) back();
      giveBack(was, element.closest("dialog"));
    };
  }, [element, stand, safe, now]);
  // A step further in has come over it: nobody sees it, and its ways out would be heard for the step's.
  const steps = useContext(StepPlace);
  const over = steps?.over;
  useLayoutEffect(() => {
    if (over === undefined) return;
    if (partOf(element)?.getAttribute("data-drawer-part") !== over()) sayNo(now);
    // Asked as the step over it went, it could not take the keyboard until it was in view.
    else if (document.activeElement === document.body) safe.current?.focus({ preventScroll: true });
  }, [element, safe, now, over, steps?.shown]);
  // What its act was refused makes it longer, beneath the foot.
  useEffect(() => {
    if (!held) block.current?.scrollIntoView({ block: "nearest" });
  }, [held]);
  const body = partOf(element)?.querySelector("[data-drawer-body]") ?? null;
  // What it was asked of cannot change under it while it is sent.
  useEffect(() => {
    if (!held) return undefined;
    const behind = [...(body?.children ?? [])].filter((each) => each !== block.current && !each.hasAttribute("inert"));
    for (const each of behind) each.toggleAttribute("inert", true);
    return () => {
      for (const each of behind) each.toggleAttribute("inert", false);
    };
  }, [held, body]);
  if (body === null) return null;
  const titleId = `${id}title`;
  const wordsId = `${id}words`;
  return (
    <>
      {createPortal(
        <div ref={block} className={styles.question} data-question="">
          <h3 className={typeLook("card", styles.title)} id={titleId}>
            {asked.title}
          </h3>
          {asked.words !== null && <div id={wordsId}>{asked.words}</div>}
        </div>,
        body,
      )}
      {createPortal(<Answers asked={asked} titleId={titleId} wordsId={wordsId} />, element)}
    </>
  );
}

/** Tells its drawer that a press outside it, or a drag, is no answer. */
function WantsAnswer() {
  const changed = useContext(DrawerChanged);
  useEffect(() => {
    changed();
  }, [changed]);
  return null;
}

function InOwnDrawer(asked: PlacedQuestion) {
  const { safe } = asked;
  const id = useId();
  const titleId = `${id}title`;
  const wordsId = `${id}words`;
  // On a phone its drawer hears Back itself.
  const isPhone = useIsPhone();
  useReadWithin(safe, asked.title);
  useBackIsNo(useNow(asked), !isPhone);
  // After the drawer has opened, which takes the keyboard itself.
  useLayoutEffect(() => {
    safe.current?.focus();
  }, [safe]);
  const drawn = {
    title: asked.title,
    titleId,
    busy: asked.held,
    foot: <Answers asked={asked} titleId={titleId} wordsId={wordsId} />,
    children: (
      <>
        <WantsAnswer />
        {asked.words !== null && <div id={wordsId}>{asked.words}</div>}
      </>
    ),
  };
  return asked.step ? <DrawerStep {...drawn} onBack={asked.onNo} /> : <Drawer {...drawn} onClose={asked.onNo} />;
}

export function QuestionDrawer(asked: PlacedQuestion) {
  const foot = useContext(DrawerFoot);
  if (foot === null) return <InOwnDrawer {...asked} />;
  // The foot of a drawer that opens asking is drawn first.
  if (foot.element === null) return null;
  return asked.step ? (
    <InOwnDrawer {...asked} />
  ) : (
    <InOpenDrawer {...asked} element={foot.element} stand={foot.stand} />
  );
}
