// A row that opens where its name does, pressed anywhere on it: the press is handed to the name's own link or button, so
// the words in the row can still be selected and copied, which an unseen cover over the row would stop.
// Only the console's rows open so: it listens once (apps/ops/src/main.tsx), and an app whose rows open nothing loads none
// of this.

/** What does its own act in a row, or stands over it: a press there is never the row's. */
const OWN = "a, button, input, select, textarea, label, summary, audio, video, dialog, [popover]";

/** The control that names a row and opens it: its head cell's link or button, or one that says it is (data-opener). */
const NAME = 'th[scope="row"] :is(a, button):not(dialog *), [data-opener]:not(dialog *)';

/** A table's row (./Table.tsx), but in a drawer, where only its name opens; or a list's that opens at its end (./ListRow.tsx). */
const ROW = "[data-cards] > tbody > tr:not(dialog *), [data-opens]";

/** The name that opens a row, unless it is switched off. */
function nameOf(row: Element): HTMLElement | null {
  const name = row.querySelector<HTMLElement>(NAME);
  return name === null || name.matches(":disabled, [aria-disabled='true']") ? null : name;
}

/** The name a press belongs to: none where it fell on something with an act of its own, or on no row that opens. */
function pressed({ target }: MouseEvent): HTMLElement | null {
  if (!(target instanceof Element) || target.closest(OWN) !== null) return null;
  const row = target.closest(ROW);
  return row === null ? null : nameOf(row);
}

/** Marks a table's row under the pointer as one that opens (data-opens), so it lights: the pointer comes before a press. */
function mark({ target }: MouseEvent): void {
  const row = target instanceof Element ? target.closest(ROW) : null;
  if (row instanceof HTMLTableRowElement) row.toggleAttribute("data-opens", nameOf(row) !== null);
}

/** Whether words in the row are selected, as a drag across them leaves them. */
function selecting(name: HTMLElement): boolean {
  const chosen = getSelection();
  const row = name.closest(ROW);
  if (chosen === null || chosen.isCollapsed || chosen.rangeCount === 0 || row === null) return false;
  return chosen.getRangeAt(0).intersectsNode(row);
}

/** Listens for presses on the rows in `root`; returns what stops it. */
export function pressRows(root: HTMLElement): () => void {
  const down = (event: MouseEvent) => {
    const name = pressed(event);
    // Else a middle press starts the browser's own scrolling, and one with Shift selects from the last place pressed.
    if (name instanceof HTMLAnchorElement && (event.button === 1 || event.shiftKey)) event.preventDefault();
  };
  const press = (event: MouseEvent) => {
    const middle = event.button === 1;
    if (event.defaultPrevented || (event.button !== 0 && !middle)) return;
    const name = pressed(event);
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
  root.addEventListener("pointerover", mark);
  root.addEventListener("mousedown", down);
  root.addEventListener("click", press);
  root.addEventListener("auxclick", press);
  return () => {
    root.removeEventListener("pointerover", mark);
    root.removeEventListener("mousedown", down);
    root.removeEventListener("click", press);
    root.removeEventListener("auxclick", press);
  };
}
