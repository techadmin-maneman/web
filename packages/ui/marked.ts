// The box marked wrong nearest something on the page: where a form's refusal, or what it still needs, takes the reader;
// and the day or time whose words name none, which holds its form back.

// `data-missing` marks what is no box and cannot be invalid: the button that adds a line, where there is none.
const MARKED = '[aria-invalid]:not([aria-invalid="false"]), [data-missing]';
const TAKES_FOCUS = "input, select, textarea, button, [tabindex]";

/**
 * Goes to a day's or a time's box whose words name none, in the form of `from`, else its dialog, else the page outside
 * any: true where there is one, and nothing is to be sent. It holds "", which would go as no day while the box says one.
 */
export function goToUnread(from: Element): boolean {
  const sentWith = (part: Element) => part.closest("form, dialog");
  const box = [...document.querySelectorAll<HTMLElement>("[data-untaken]:enabled")].find(
    (each) => sentWith(each) === sentWith(from),
  );
  if (box === undefined) return false;
  box.focus({ preventScroll: true });
  box.scrollIntoView({ block: "nearest" });
  return true;
}

/** The first box marked wrong in the smallest part of the page that holds one and this, a <form> or not. */
function markedNear(from: Element | null): Element | null {
  const part = from?.parentElement ?? null;
  return part === null ? null : (part.querySelector(MARKED) ?? markedNear(part));
}

/** Goes to it: the box itself, or the first of a group's. */
export function goToMarked(from: Element): void {
  const box = from.querySelector(MARKED) ?? markedNear(from);
  const control = box?.matches(TAKES_FOCUS) === true ? box : box?.querySelector(TAKES_FOCUS);
  if (!(control instanceof HTMLElement)) return;
  control.focus({ preventScroll: true });
  // A group can stand taller than the screen, with the line that says what is missing beneath it.
  (box?.querySelector('[role="alert"]') ?? box)?.scrollIntoView({ block: "nearest" });
}
