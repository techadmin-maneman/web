// The words of an action drawn as its icon (./icon-actions.ts), shown above it as the pointer rests on it, the keyboard
// comes to it or a finger presses and holds it, and gone on leaving, on Escape, on a scroll, as the window changes size
// or on the next touch. One that cannot act yet says what it waits for beneath its name: the line its aria-describedby
// names (./Missing.tsx). A list drawn as its icon says the choice in force. Words that change while they show, as an
// action is sent and answered, change there too.
// One label serves the whole app: it stands in the browser's top layer, so a drawer or a dialog never covers it. It
// is drawn for the eye alone; the button's own words are its name for a screen reader.

import { useEffect, useRef } from "react";
import { typeLook } from "./type.ts";
import styles from "./action-tips.module.css";

/** How long the pointer rests before the words show, in milliseconds; the keyboard shows them at once. */
const REST = 350;
/** How long a finger holds an action before its words show instead of it acting, in milliseconds. */
const HOLD = 500;
/** After one action's words go, how long the next one's show without a rest, in milliseconds. */
const NEXT = 500;
/** The gap between an action and its words, and the least room kept from the window's edge, in pixels. */
const GAP = 6;

/** The element whose words show: an action that names them in `data-tip`. */
const tipped = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;

/** What an action that cannot act yet waits for: the text of the lines its aria-describedby names. */
function waitsFor(at: HTMLElement): string {
  if (at.getAttribute("aria-disabled") !== "true") return "";
  return (at.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => (id === "" ? "" : (document.getElementById(id)?.textContent ?? "").trim()))
    .filter((line) => line !== "")
    .join(" ");
}

/** Whether it is a list in plain sight, which shows its choice itself. */
const saysItself = (at: HTMLElement): boolean =>
  at instanceof HTMLSelectElement && getComputedStyle(at).opacity !== "0";

/**
 * Places the words above the action, or beneath it where the window has no room above or something to read or press
 * stands there (data-tips-beneath), inside the window's edges.
 */
function place(tip: HTMLElement, at: HTMLElement): void {
  // Measured from the window's left edge, with the whole width to grow into, not where the last tip stood.
  tip.style.setProperty("--tip-x", "0px");
  const box = at.getBoundingClientRect();
  const own = tip.getBoundingClientRect();
  const left = Math.min(Math.max(GAP, box.left + box.width / 2 - own.width / 2), window.innerWidth - own.width - GAP);
  const above = box.top - own.height - GAP;
  const beneath = box.bottom + GAP;
  const under = at.closest("[data-tips-beneath]") !== null && beneath + own.height + GAP <= window.innerHeight;
  tip.style.setProperty("--tip-x", `${String(Math.round(left))}px`);
  tip.style.setProperty("--tip-y", `${String(Math.round(above >= GAP && !under ? above : beneath))}px`);
}

/** What an action's words are drawn from: its own, and whether and why it cannot act yet. */
const WORDS_FROM = ["data-tip", "aria-disabled", "aria-describedby"];

/** The one label: shown for an action, with what it waits for on a line beneath, and hidden. */
function labelOf(element: HTMLElement) {
  let shownFor: HTMLElement | null = null;
  let leftAt = -Infinity;
  const changed = new MutationObserver(() => {
    if (shownFor !== null) label.show(shownFor);
  });
  const label = {
    showing: (at: HTMLElement | null) => at === shownFor,
    /** How long the pointer rests before the words show: not at all beside one whose words have only just gone. */
    rest: () => (performance.now() - leftAt < NEXT ? 0 : REST),
    hide() {
      if (shownFor !== null) leftAt = performance.now();
      shownFor = null;
      changed.disconnect();
      if (element.matches(":popover-open")) element.hidePopover();
    },
    show(at: HTMLElement) {
      if (at.matches(":disabled") || saysItself(at)) return;
      const keys = at.getAttribute("aria-keyshortcuts") ?? "";
      // A button in its own words has an empty tip: only what it waits for is left to say.
      const name = [at.dataset.tip ?? "", keys].filter((part) => part !== "").join("  ");
      const lines = [name, waitsFor(at)].filter((line) => line !== "");
      if (lines.length === 0) return;
      element.replaceChildren(
        ...lines.map((line) => Object.assign(document.createElement("span"), { textContent: line })),
      );
      if (!element.matches(":popover-open")) element.showPopover();
      place(element, at);
      if (at === shownFor) return;
      shownFor = at;
      changed.disconnect();
      changed.observe(at, { attributeFilter: WORDS_FROM });
    },
  };
  return label;
}

type Label = ReturnType<typeof labelOf>;
type Handler = readonly [Document | Window, string, (event: Event) => void, boolean];

/**
 * A wait under way; the action a held finger showed the words of, whose ending tap does not act on it; and whether the
 * last press was a finger's, the only press whose menu the label keeps away.
 */
interface Hold {
  timer?: ReturnType<typeof setTimeout>;
  held: HTMLElement | null;
  touch: boolean;
}

/** What the pointer and the finger do to the label: a rest shows the words, a hold shows them instead of acting. */
function pointerHandlers(label: Label, hold: Hold, hide: () => void, held: boolean): Handler[] {
  const later = (at: HTMLElement, wait: number, holding: boolean) => {
    hold.timer = setTimeout(() => {
      label.show(at);
      if (holding) hold.held = at;
    }, wait);
  };
  const stop = () => {
    clearTimeout(hold.timer);
  };
  const over = (event: Event) => {
    const at = tipped(event.target);
    if ((event as PointerEvent).pointerType === "touch" || (at !== null && label.showing(at))) return;
    hide();
    if (at !== null) later(at, label.rest(), false);
  };
  const down = (event: Event) => {
    hide();
    hold.held = null;
    hold.touch = (event as PointerEvent).pointerType === "touch";
    const at = tipped(event.target);
    // A list opens under a finger however long it is held, and shows its choice itself.
    if (held && hold.touch && at !== null && !(at instanceof HTMLSelectElement)) later(at, HOLD, true);
  };
  const tap = (event: Event) => {
    const { held: shown } = hold;
    if (shown === null) return;
    hold.held = null;
    // A click from the keyboard (no pointer, detail 0) is always the person's own.
    if ((event as MouseEvent).detail === 0 || !(event.target instanceof Node) || !shown.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const menu = (event: Event) => {
    if (hold.held !== null || (hold.touch && tipped(event.target) !== null)) event.preventDefault();
  };
  return [
    [document, "pointerover", over, false],
    [document, "pointerdown", down, false],
    [document, "pointerup", stop, false],
    [document, "pointercancel", stop, false],
    [document, "click", tap, true],
    [document, "contextmenu", menu, false],
    [document, "keydown", () => (hold.held = null), true],
  ];
}

/** What the keyboard and a scroll do to the label: focus shows the words at once; Escape and a scroll take them away. */
function otherHandlers(label: Label, hide: () => void): Handler[] {
  const focus = (event: Event) => {
    const at = tipped(event.target);
    hide();
    if (at?.matches(":focus-visible")) label.show(at);
  };
  const key = (event: Event) => {
    if ((event as KeyboardEvent).key === "Escape") hide();
  };
  // Another choice made in a list whose words show: its new words, once the page has drawn them.
  const change = (event: Event) => {
    const at = tipped(event.target);
    if (at === null || !label.showing(at)) return;
    requestAnimationFrame(() => {
      if (label.showing(at)) label.show(at);
    });
  };
  return [
    [document, "focusin", focus, false],
    [document, "focusout", hide, false],
    [document, "keydown", key, false],
    [document, "change", change, false],
    [window, "scroll", hide, true],
    [window, "resize", hide, false],
  ];
}

/** The label following the page's actions; the cleanup that stops it. */
function follow(element: HTMLElement, held: boolean, late: boolean): () => void {
  const label = labelOf(element);
  const hold: Hold = { held: null, touch: false };
  const hide = () => {
    clearTimeout(hold.timer);
    label.hide();
  };
  const handlers = [...pointerHandlers(label, hold, hide, held), ...otherHandlers(label, hide)];
  for (const [target, type, handler, capture] of handlers) target.addEventListener(type, handler, capture);
  if (late) {
    // A finger's last tap is no pointer resting.
    const focused = tipped(document.activeElement);
    const pointed = matchMedia("(hover: hover)").matches
      ? tipped([...document.querySelectorAll(":hover")].at(-1) ?? null)
      : null;
    if (focused?.matches(":focus-visible")) label.show(focused);
    else if (pointed !== null)
      hold.timer = setTimeout(() => {
        label.show(pointed);
      }, REST);
  }
  return () => {
    hide();
    for (const [target, type, handler, capture] of handlers) target.removeEventListener(type, handler, capture);
  };
}

export function ActionTips({
  held = true,
  late = false,
}: {
  /** Whether a finger's hold shows the words instead of acting: not in a phone's app, whose icons act however pressed. */
  readonly held?: boolean;
  /** Loaded beside the page, so the pointer or the keyboard may be on an icon already: its words show as this comes. */
  readonly late?: boolean;
}) {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = tip.current;
    if (element === null || typeof element.showPopover !== "function") return;
    return follow(element, held, late);
  }, [held, late]);
  return <div ref={tip} popover="manual" className={typeLook("caption", styles.tip)} aria-hidden="true" />;
}
