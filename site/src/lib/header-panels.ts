// The header's panel of hair systems and its menu (../components/Header.astro), which open by themselves, shut again: by
// Escape, a press or the focus outside them, a link in them, or no longer being drawn, as when the screen grows or shrinks
// to the other's width. While the menu covers the screen, nothing behind it can be reached.

export function tendHeaderPanels(): void {
  for (const panel of document.querySelectorAll<HTMLDetailsElement>("[data-header-panel]")) {
    const isMenu = panel.dataset.headerPanel === "screen";
    const shut = (): void => {
      panel.open = false;
      if (isMenu) holdPageBehind(panel);
    };
    const isOutside = (target: EventTarget | null): boolean => target instanceof Node && !panel.contains(target);

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !panel.open) return;
      shut();
      panel.querySelector("summary")?.focus();
    });
    // Not a click: an iPhone sends none for a tap on plain words.
    document.addEventListener("pointerdown", (event) => {
      if (isOutside(event.target)) shut();
    });
    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("a") !== null) shut();
    });
    // The try-on can leave its first step, and the site's header with it, while the menu is open (ADR 0371).
    new ResizeObserver(() => {
      const isDrawn = panel.getClientRects().length > 0;
      if (panel.open && !isDrawn) shut();
    }).observe(panel);

    if (isMenu) {
      panel.addEventListener("toggle", () => {
        holdPageBehind(panel);
      });
      holdPageBehind(panel);
    } else {
      panel.addEventListener("focusout", (event) => {
        if (isOutside(event.relatedTarget)) shut();
      });
    }
  }
}

/** Every part of the page but the header, out of reach while the menu is open. */
function holdPageBehind(menu: HTMLDetailsElement): void {
  for (const part of document.body.children) {
    if (part instanceof HTMLElement && !part.contains(menu)) part.inert = menu.open;
  }
}
