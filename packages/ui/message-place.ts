// Where the message at the foot of the window stands (./Messages.tsx): clear of what is pressed beneath it, and, where it
// stands on the page, with room at the page's end to bring what it lies over out from under it.

/** A drawer's or a sheet's own buttons: its foot's, or a form's in its body. */
const FOOT = "[data-panel-foot]";
export const ACTS = `${FOOT} :is(a, button), dialog [type="submit"]`;

/** A page's own foot: its action, and the line that says what that waits for. */
const PAGE_FOOT = "[data-page-foot]";

/** What a page ends with, whose foot is where its last line can be scrolled to. */
const PAGE_END = "[data-page-end]";

/** What a panel is typed or chosen in. */
export const BOXES = "input, select, textarea";

/** The message's own gap from a sheet beneath it, and from the window's top. */
const ROOM_PX = 24;

/** Its gap from the buttons beneath it, as the stylesheet adds to --local-foot (--sp-12). */
const GAP_PX = 12;

/** The whole foot a button is in, not a row of buttons within it: why it was refused may stand above them. */
function footOf(act: Element): Element {
  let foot = act;
  for (let at = act.closest(FOOT); at !== null; at = at.parentElement?.closest(FOOT) ?? null) foot = at;
  return foot;
}

/**
 * What the message must not lie over: with no panel open, the page's own foot; else the whole of a sheet with room for it
 * above, whose buttons are anywhere in it, as the SOS and a question's answers are, or a panel's own buttons.
 */
function beneath(on: HTMLElement, height: number): readonly Element[] {
  if (on.localName !== "dialog") return [...on.querySelectorAll(PAGE_FOOT)];
  if (on.offsetTop > height + ROOM_PX) return [on];
  return [...on.querySelectorAll(ACTS)].map(footOf);
}

/**
 * Lifts the message clear of what is beneath it, each taken where it comes to rest and not where it is on its way in, and
 * again of what it then lies over, for as long as there is room.
 */
export function standClear(host: HTMLElement): void {
  host.style.removeProperty("--local-foot");
  const on = host.parentElement;
  const box = host.firstElementChild?.getBoundingClientRect();
  if (on === null || box === undefined) return;
  const now = on.getBoundingClientRect();
  const slides = on.localName === "dialog";
  const aside = slides ? on.offsetLeft - now.left : 0;
  const down = slides ? on.offsetTop - now.top : 0;
  // The host's own place, which the message's rising and a finger do not move.
  const { height, bottom: rests } = host.getBoundingClientRect();
  const inWay = beneath(on, height)
    .map((each) => each.getBoundingClientRect())
    .filter((each) => each.height > 0 && box.right > each.left + aside && box.left < each.right + aside)
    .map((each) => ({ top: each.top + down, bottom: each.bottom + down }));
  let bottom = rests;
  for (;;) {
    const under = inWay.filter((each) => each.top < bottom + GAP_PX && each.bottom > bottom - height);
    const top = Math.min(...under.map((each) => each.top));
    if (under.length === 0 || top - GAP_PX - height < 0) return;
    bottom = top - GAP_PX;
    host.style.setProperty("--local-foot", `${String(window.innerHeight - top)}px`);
  }
}

/** Whether the message lies over a box of the panel. */
export function liesOverBox(message: Element | null, panel: Element): boolean {
  const over = message?.getBoundingClientRect();
  if (over === undefined) return false;
  return [...panel.querySelectorAll(BOXES)].some((each) => {
    const { top, bottom, left, right } = each.getBoundingClientRect();
    return over.top < bottom && over.bottom > top && over.left < right && over.right > left;
  });
}

/** The room each page's end has of its own, read before any is added. */
const OWN = new WeakMap<Element, number>();

/** Each end given room, and its scroller, until it is taken back: the page may have changed under the message meanwhile. */
const GIVEN = new Map<HTMLElement, HTMLElement>();

/** Each page's end, and what scrolls it: itself, or what it is in. */
function pageEnds(): readonly (readonly [end: HTMLElement, scroller: HTMLElement])[] {
  return [...document.querySelectorAll<HTMLElement>(PAGE_END)].map((end) => {
    const scrolls = /auto|scroll/.test(getComputedStyle(end).overflowY);
    return [end, scrolls ? end : (end.parentElement ?? end)];
  });
}

/** Gives the page room at its end, so its last line, by a finger or the keyboard, comes out from under the message. */
export function makeRoom(host: HTMLElement): void {
  const { top } = host.getBoundingClientRect();
  const ends = pageEnds();
  takeRoomBack(new Set(ends.flat()));
  for (const [end, scroller] of ends) {
    const own = OWN.get(end) ?? (Number.parseFloat(getComputedStyle(end).paddingBottom) || 0);
    OWN.set(end, own);
    const covered = Math.min(scroller.getBoundingClientRect().bottom, window.innerHeight) - top + GAP_PX;
    end.style.paddingBottom = covered > own ? `${String(covered)}px` : "";
    scroller.style.scrollPaddingBottom = covered > 0 ? `${String(covered)}px` : "";
    scroller.onscroll = null;
    GIVEN.set(end, scroller);
  }
}

/** Takes that room away, as the message goes, or from a page that has gone from under it: all but what is `still` there. */
export function takeRoomBack(still: ReadonlySet<HTMLElement> = new Set()): void {
  for (const [end, scroller] of GIVEN) {
    if (still.has(end)) continue;
    const added = (Number.parseFloat(end.style.paddingBottom) || 0) - (OWN.get(end) ?? 0);
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    if (end.isConnected && scrollTop > 0 && scrollTop > scrollHeight - clientHeight - added) {
      // Scrolled into it, the page would move under a finger: it goes once the page is scrolled out.
      scroller.onscroll = () => {
        takeRoomBack();
      };
      continue;
    }
    end.style.paddingBottom = "";
    scroller.style.scrollPaddingBottom = "";
    scroller.onscroll = null;
    GIVEN.delete(end);
  }
}
