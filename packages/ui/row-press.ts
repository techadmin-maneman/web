// A row that opens where its name does, pressed anywhere on it: the press is handed to the name's own link or button, so
// the words in the row can still be selected and copied, which an unseen cover over the row would stop.
// A row that opens carries data-opens (./Table.tsx, ./ListRow.tsx).

/** What does its own act in a row, or stands over it: a press there is never the row's. */
const OWN = "a, button, input, select, textarea, label, summary, audio, video, dialog, [popover]";

/** The control that names a row and opens it: its head cell's link or button, or one that says it is (data-opener). */
const NAME = 'th[scope="row"] :is(a, button):not(dialog *), [data-opener]:not(dialog *)';

export const nameOf = (row: Element): HTMLElement | null => row.querySelector<HTMLElement>(NAME);

/** The name a press belongs to: none where it fell on something with an act of its own, or on no row that opens. */
function pressed(root: HTMLElement, { target }: MouseEvent): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const own = target.closest(OWN);
  if (own !== null && root.contains(own)) return null;
  const row = target.closest("[data-opens]");
  if (row === null || !root.contains(row)) return null;
  const name = nameOf(row);
  return name === null || name.matches(":disabled, [aria-disabled='true']") ? null : name;
}

/** Whether words in the row are selected, as a drag across them leaves them. */
function selecting(name: HTMLElement): boolean {
  const chosen = getSelection();
  const row = name.closest("[data-opens]");
  if (chosen === null || chosen.isCollapsed || chosen.rangeCount === 0 || row === null) return false;
  return chosen.getRangeAt(0).intersectsNode(row);
}

/** Listens for presses on the rows in `root`; returns what stops it. */
export function pressRows(root: HTMLElement): () => void {
  const down = (event: MouseEvent) => {
    const name = pressed(root, event);
    // Else a middle press starts the browser's own scrolling, and one with Shift selects from the last place pressed.
    if (name instanceof HTMLAnchorElement && (event.button === 1 || event.shiftKey)) event.preventDefault();
  };
  const press = (event: MouseEvent) => {
    const middle = event.button === 1;
    if (event.defaultPrevented || (event.button !== 0 && !middle)) return;
    const name = pressed(root, event);
    if (name === null || (middle ? !(name instanceof HTMLAnchorElement) : selecting(name))) return;
    // What it opens gives the keyboard back to the name as it closes.
    name.focus({ preventScroll: true });
    const { detail, ctrlKey, metaKey, shiftKey, altKey } = event;
    name.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        detail,
        ctrlKey: ctrlKey || middle,
        metaKey,
        shiftKey,
        altKey,
      }),
    );
  };
  root.addEventListener("mousedown", down);
  root.addEventListener("click", press);
  root.addEventListener("auxclick", press);
  return () => {
    root.removeEventListener("mousedown", down);
    root.removeEventListener("click", press);
    root.removeEventListener("auxclick", press);
  };
}
