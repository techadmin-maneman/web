// The header's panel of hair systems and its menu (../components/Header.astro), which open by themselves, shut again: by
// Escape, a press or the focus outside them, a link in them, or the screen growing or shrinking to the other's width.
// While the menu covers the screen, nothing behind it can be reached.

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
    document.addEventListener("click", (event) => {
      const onLink = event.target instanceof Element && event.target.closest("a") !== null;
      if (onLink || isOutside(event.target)) shut();
    });
    window.addEventListener("resize", () => {
      const isDrawn = panel.getClientRects().length > 0;
      if (panel.open && !isDrawn) shut();
    });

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
