// A drawer is one part, its head, body and foot; a step further in is another, drawn over it while it waits hidden. What
// looks for a head, a body or a foot looks in the part it stands in, or it would find one nobody sees.

/** The part of a drawer this is in; the whole of a sheet or a dialog, which has none. */
export const partOf = (at: Element | null | undefined): Element | null =>
  at?.closest("[data-drawer-part]") ?? at?.closest("dialog") ?? null;
