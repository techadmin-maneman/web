// A form's fields at fault, found for the visitor: on a phone the button is screens below the address, so after a
// check or a refusal marks fields, the first of them is brought into view and focused.

import { useEffect, useState } from "preact/hooks";

export type FormRef = { current: HTMLFormElement | null };

/**
 * Whether the whole field is on the screen, with nothing over its top or its foot: the site's header fixed at the
 * screen's top, or a bar fixed at its foot.
 */
function inSight(field: HTMLElement): boolean {
  const box = field.getBoundingClientRect();
  if (box.top < 0 || box.bottom > innerHeight) return false;
  const middle = box.left + box.width / 2;
  return [box.top + 1, box.bottom - 1].every((y) => {
    const seen = document.elementFromPoint(middle, y);
    return seen !== null && (field.contains(seen) || seen.contains(field));
  });
}

/**
 * Brings a field into view, and focuses it; `told` is what it is told, brought into view instead where it stands apart
 * from the field. What is in sight already stays where it is, so the page does not move under the visitor: a city
 * page's hero form, at the screen's foot, among them. It is scrolled to as the page scrolls, smoothly, unless the view
 * it is in has only now been drawn.
 */
export function focusInSight(field: HTMLElement, told: HTMLElement = field, behavior: ScrollBehavior = "auto"): void {
  if (!inSight(told)) told.scrollIntoView({ block: "center", behavior });
  field.focus({ preventScroll: true });
}

/** Brings the form's first field marked invalid into view, and focuses it. */
function focusFirstInvalid(form: HTMLFormElement): void {
  const first = form.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (first !== null) focusInSight(first);
}

/** Returns what to call once fields are marked: the first is focused when the marks have been drawn. */
export function useInvalidFocus(form: FormRef): () => void {
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    if (asked > 0 && form.current !== null) focusFirstInvalid(form.current);
  }, [asked, form]);

  return () => {
    setAsked((count) => count + 1);
  };
}
