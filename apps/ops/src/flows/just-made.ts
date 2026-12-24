// What is said on the page a flow just added, copied or deleted leads to, once: the page it was done on has gone.

let said: { readonly path: string; readonly words: string } | null = null;

export function sayAt(path: string, words: string): void {
  said = { path, words };
}

export const saidAt = (path: string): string | null => (said?.path === path ? said.words : null);

/** Said now, so not again as the page is opened next. */
export function wasSaid(): void {
  said = null;
}
