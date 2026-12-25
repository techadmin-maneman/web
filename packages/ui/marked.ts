// The box marked wrong nearest something on the page: where a form's refusal, or what it still needs, takes the reader.

// `data-missing` marks what is no box and cannot be invalid: the button that adds a line, where there is none.
const MARKED = '[aria-invalid]:not([aria-invalid="false"]), [data-missing]';
const TAKES_FOCUS = "input, select, textarea, button, [tabindex]";

/** The first box marked wrong in the smallest part of the page that holds one and this, a <form> or not. */
export function markedNear(from: Element | null): Element | null {
  const part = from?.parentElement ?? null;
  return part === null ? null : (part.querySelector(MARKED) ?? markedNear(part));
}

/** Goes to it: the box itself, or the first of a group's. */
export function goToMarked(from: Element): void {
  const box = from.querySelector(MARKED) ?? markedNear(from);
  const control = box?.matches(TAKES_FOCUS) === true ? box : box?.querySelector(TAKES_FOCUS);
  if (!(control instanceof HTMLElement)) return;
  control.focus({ preventScroll: true });
  box?.scrollIntoView({ block: "nearest" });
}
