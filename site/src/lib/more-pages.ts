// The pages built only once their wording is published, so that nothing links to one before then (../components/Header.astro,
// ../components/Footer.astro).

import { areasPage, guides } from "../content/guides.ts";
import { isShown } from "./build.ts";

/** Whether the page a link leads to is built. */
export function isBuilt({ href }: { readonly href: string }): boolean {
  if (href === "/guides") return guides.some(isShown);
  if (href === "/areas") return isShown(areasPage);
  return true;
}
