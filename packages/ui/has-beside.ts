// What a sheet asks of the panels beside its buttons (./useBeside.ts), by itself so a page with a sheet and no such panel
// loads none of the placing.

/**
 * Whether a panel stands beside its button in this dialog, a menu or a search's results: a press outside closes that
 * first, and the dialog at the next.
 */
export const hasBeside = (dialog: Element | null): boolean =>
  dialog !== null && dialog.querySelector("[data-beside]:not([data-leaving])") !== null;
