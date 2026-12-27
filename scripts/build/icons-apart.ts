// The console's icons and verbs (packages/brand/action-icons.ts), as a surface's own build reads them: a module for each
// table, with an export for each of its lines. An object is kept whole, though a phone app's parts draw some twenty of its
// 119 shapes; of a module, only what is drawn is kept, and the rest is no part of what a phone's service worker keeps
// (docs/decisions/0284-the-first-screen-and-the-precache.md).

import type { Plugin } from "vite";
import { ACTION_ICONS, VERBS } from "../../packages/brand/action-icons.ts";

const ICONS_MODULE = "\0mm-action-icons";
const VERBS_MODULE = "\0mm-verbs";

/** Every shape by its icon's name, which may be a word the language keeps for itself, as `package` is. */
const icons = Object.entries(ACTION_ICONS)
  .map(
    ([name, shape], at) =>
      `const shape${String(at)} = ${JSON.stringify(shape)};\nexport { shape${String(at)} as ${name} };`,
  )
  .join("\n");

/** Every verb by the icon that says it. */
const verbs = Object.entries(VERBS)
  .map(([verb, shape]) => {
    const icon = Object.entries(ACTION_ICONS).find(([, each]) => each === shape);
    if (icon === undefined) throw new Error(`the verb ${verb} is drawn as no icon of packages/brand/action-icons.ts`);
    return `export { ${icon[0]} as ${verb} } from ${JSON.stringify(ICONS_MODULE)};`;
  })
  .join("\n");

const tables = `export * as ACTION_ICONS from ${JSON.stringify(ICONS_MODULE)};
export * as VERBS from ${JSON.stringify(VERBS_MODULE)};`;

export const iconsApart: Plugin = {
  name: "mm-icons-apart",
  apply: "build",
  enforce: "pre",
  resolveId: (id) => ([ICONS_MODULE, VERBS_MODULE].includes(id) ? id : null),
  load(id) {
    if (id === ICONS_MODULE) return icons;
    if (id === VERBS_MODULE) return verbs;
    return /[\\/]packages[\\/]brand[\\/]action-icons\.ts$/.test(id) ? tables : null;
  },
};
