// One item of the call library, named in the page's address as "?item=...": a link from elsewhere in the console opens it,
// wherever the list has it, one retired and folded away included.

import { keepAddress } from "@maneman/ui/page-address";
import { settingsPath } from "../route.ts";

const ITEM = "item";

export const libraryItemPath = (id: string): string =>
  `${settingsPath("library")}?${new URLSearchParams({ [ITEM]: id }).toString()}`;

/** The item the address asks for; null where it names none. */
export const libraryItemAsked = (): string | null => new URLSearchParams(window.location.search).get(ITEM);

/** Takes the item out of the address once its drawer is closed, so the page drawn again does not open it again. */
export function forgetLibraryItem(): void {
  if (libraryItemAsked() !== null) keepAddress(window.location.pathname);
}
