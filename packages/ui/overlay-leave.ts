// How a panel over the page leaves (./useModal.ts). The dialog itself closes at once, so the browser hands the keyboard
// back and the page can be used straight away; what is seen going is a copy of it, which nothing can press, focus or
// read out. The panel's own styles say how `[data-leaving]` goes, from wherever a finger had left it
// (./panel-head.module.css). A browser that cannot show the copy over the page shows none.

/** The longest a copy stays, should the browser never say its going is over. */
const GONE_MS = 300;

const nothing = () => undefined;

/** What a clone leaves behind: what a list had chosen, a canvas's picture, and, once it is shown, how far each part was scrolled. */
function bring(from: Element, to: Element): () => void {
  const copies = [...to.querySelectorAll("*")];
  const scrolls: (() => void)[] = [];
  [...from.querySelectorAll("*")].forEach((each, at) => {
    const copy = copies[at];
    if (copy === undefined) return;
    const { scrollTop, scrollLeft } = each;
    if (scrollTop !== 0 || scrollLeft !== 0) {
      scrolls.push(() => {
        copy.scrollTop = scrollTop;
        copy.scrollLeft = scrollLeft;
      });
    }
    if (each instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) copy.selectedIndex = each.selectedIndex;
    if (each instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement && each.width > 0 && each.height > 0) {
      copy.getContext("2d")?.drawImage(each, 0, 0);
    }
  });
  return () => {
    for (const scroll of scrolls) scroll();
  };
}

/**
 * Shows a copy of `shown` leaving, as it closes. Call it while the dialog is still open, so where it was scrolled to can
 * be read. What it gives back takes the copy away at once, for a dialog opened again where it was.
 */
export function leave(shown: HTMLElement): () => void {
  if (typeof shown.showPopover !== "function" || !shown.isConnected) return nothing;
  // A dialog too, though never an open one, so what a style says of a table or a box in a dialog holds as it goes.
  const copy = document.createElement(shown.localName);
  for (const { name, value } of shown.attributes) {
    if (name === "class" || name.startsWith("data-")) copy.setAttribute(name, value);
  }
  // Never as an attribute, which the content security policy refuses.
  copy.style.cssText = shown.style.cssText;
  delete copy.dataset.dragging;
  copy.dataset.leaving = "";
  copy.popover = "manual";
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.append(...shown.cloneNode(true).childNodes);
  const scroll = bring(shown, copy);
  for (const each of copy.querySelectorAll("*")) {
    for (const name of ["id", "name", "autofocus"]) each.removeAttribute(name);
  }
  // A page of its own, or a film, would only start again. A dialog open in it, a question asked over it, is no part of
  // its picture: out of the browser's top layer it would be drawn among its words.
  for (const each of copy.querySelectorAll("iframe, video, audio, dialog, [data-leaving]")) each.remove();

  // Beside the dialog, so it is drawn in the same look; where the page around it goes too, so does the copy.
  shown.after(copy);
  copy.showPopover();
  scroll();

  const done = () => {
    window.clearTimeout(timer);
    copy.remove();
  };
  const timer = window.setTimeout(done, GONE_MS);
  copy.addEventListener("animationend", (event) => {
    if (event.target === copy) done();
  });
  return done;
}
