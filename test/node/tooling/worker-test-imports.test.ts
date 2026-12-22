// A Worker test loads the whole app only where it calls it. test/worker/helpers.ts imports src/app.ts, about a thousand
// modules fetched one by one for each test file, so a file that needs only the settings, the fakes or the clock imports
// them from test/worker/basics.ts, and the setup every file runs imports neither the app nor what brings it.

import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const HELPERS = "test/worker/helpers.ts";

/** What helpers.ts defines itself, for the tests that call the app, and not what it passes on from basics.ts. */
const appHelpers = new Set(
  [...readFileSync(HELPERS, "utf8").matchAll(/^export (?:async )?(?:function|const|interface|type) (\w+)/gm)].map(
    (match) => match[1] ?? "",
  ),
);

/** The names a file takes from helpers.ts when it runs, or null where it imports nothing from there. */
function takenFromHelpers(source: string): string[] | null {
  const imports = [...source.matchAll(/^(?:import|export) \{([^}]*)\} from "\.[^"]*\/helpers\.ts";/gm)];
  if (imports.length === 0) return null;
  return imports
    .flatMap((match) => (match[1] ?? "").split(","))
    .map((name) => name.trim())
    .filter((name) => name !== "" && !name.startsWith("type "))
    .map((name) => name.split(" as ")[0] ?? name);
}

const files = globSync("test/worker/**/*.ts").map((file) => file.replaceAll("\\", "/"));

describe("what a Worker test loads", () => {
  it("finds the helpers that need the app, and the tests that use them", () => {
    expect([...appHelpers]).toEqual(expect.arrayContaining(["appFor", "request"]));
    expect(files.filter((file) => takenFromHelpers(readFileSync(file, "utf8")) !== null).length).toBeGreaterThan(100);
  });

  it("is the app only where the file uses a helper that needs it", () => {
    const needless = files.filter((file) => {
      const taken = takenFromHelpers(readFileSync(file, "utf8"));
      return taken !== null && !taken.some((name) => appHelpers.has(name));
    });
    expect(needless, "these need only test/worker/basics.ts").toEqual([]);
  });

  it("is never the app because of the setup or the basics", () => {
    for (const file of ["test/worker/setup.ts", "test/worker/basics.ts"]) {
      const imported = [...readFileSync(file, "utf8").matchAll(/ from "([^"]+)";/g)].map((match) => match[1]);
      for (const app of ["cloudflare:test", "./helpers.ts", "../../src/app.ts", "../../src/index.ts"]) {
        expect(imported, file).not.toContain(app);
      }
    }
  });
});
