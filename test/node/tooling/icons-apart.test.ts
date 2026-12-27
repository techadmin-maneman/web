// A surface's own build keeps only the icons it draws (scripts/build/icons-apart.ts), each the shape its name has in
// packages/brand/action-icons.ts, whichever table it is read by.

import { resolve } from "node:path";
import { build } from "vite";
import { expect, it } from "vitest";
import { ACTION_ICONS, VERBS } from "../../../packages/brand/action-icons.ts";
import { iconsApart } from "../../../scripts/build/icons-apart.ts";

/** What a build of `source` comes to, and what it exports. */
async function built(source: string): Promise<{ readonly code: string; readonly drawn: unknown }> {
  const table = resolve("packages/brand/action-icons.ts").replaceAll("\\", "/");
  const result = await build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, minify: false, lib: { entry: "entry", formats: ["es"] } },
    plugins: [
      iconsApart,
      {
        name: "entry",
        enforce: "pre",
        resolveId: (id) => (id.endsWith("entry") ? "\0entry" : null),
        load: (id) =>
          id === "\0entry" ? `import { ACTION_ICONS, VERBS } from ${JSON.stringify(table)};\n${source}` : null,
      },
    ],
  });
  if (!Array.isArray(result) || result[0] === undefined) throw new Error("nothing was built");
  const { code } = result[0].output[0];
  const { drawn } = (await import(`data:text/javascript,${encodeURIComponent(code)}`)) as { drawn: unknown };
  return { code, drawn };
}

it("keeps the shapes a build draws, and no other", async () => {
  const { code, drawn } = await built("export const drawn = [ACTION_ICONS.package, VERBS.delete];");
  expect(drawn).toEqual([ACTION_ICONS.package, VERBS.delete]);
  const kept = Object.values(ACTION_ICONS).filter((shape) => code.includes(JSON.stringify(shape)));
  expect(kept.sort()).toEqual([ACTION_ICONS.package, VERBS.delete].sort());
});

it("gives every name of both tables its own shape", async () => {
  const { drawn } = await built("export const drawn = [{ ...ACTION_ICONS }, { ...VERBS }];");
  expect(drawn).toEqual([ACTION_ICONS, VERBS]);
});
