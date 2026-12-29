// A figure in a table stands right by the shared FIGURE (packages/ui/Table.tsx), so a head, its figures and their total
// line up in every table. No stylesheet of an app's sets a table's cell right by a rule of its own.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";

/** Cells set right that hold no figure: a row's buttons, or how an item stands in words. */
const NO_FIGURE: readonly string[] = [
  "apps/ops/src/areas/served-parts.module.css .actions",
  "apps/ops/src/tasks/tasks-screen.module.css .step",
  "apps/tech/src/kit/kit.module.css .forecast :is(th, td):last-child",
];

const files = (readdirSync("apps", { recursive: true }) as string[])
  .map((path) => join("apps", path).replaceAll("\\", "/"))
  .filter((path) => /^apps\/\w+\/src\//.test(path));
const read = (path: string) => readFileSync(path, "utf8");

/** Each cell drawn in the folder, as its opening tag is written: `<td className={styles.step}>`. */
const cellsBeside = (sheet: string): string =>
  files
    .filter((path) => path.endsWith(".tsx") && path.startsWith(`${dirname(sheet)}/`))
    .flatMap((path) => read(path).match(/<t[dh]\b[^>]*>/g) ?? [])
    .join("\n");

/** The selectors in a sheet that set a table's cell right. */
function cellsSetRight(sheet: string): string[] {
  const css = read(sheet).replace(/\/\*[\s\S]*?\*\//g, "");
  const right = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, , body = ""]) => /text-align:\s*(?:right|end)/.test(body))
    .map(([, selector = ""]) => selector.trim().replace(/\s+/g, " "));
  if (right.length === 0) return [];
  const cells = cellsBeside(sheet);
  return right
    .filter((selector) => {
      if (/(?:^|[\s(>,])t[dh]\b/.test(selector)) return true;
      const last = /\.([\w-]+)[^.\s]*$/.exec(selector)?.[1];
      return last !== undefined && new RegExp(`styles\\.${last}\\b`).test(cells);
    })
    .map((selector) => `${sheet} ${selector}`);
}

it("no app's stylesheet sets a table's figures right itself", () => {
  const sheets = files.filter((path) => path.endsWith(".css"));
  expect(sheets.flatMap(cellsSetRight).sort()).toEqual([...NO_FIGURE].sort());
});
