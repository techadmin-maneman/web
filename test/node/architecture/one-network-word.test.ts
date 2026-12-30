// The technician app has one word on whether there is a network (apps/tech/src/session.ts, useNoNetwork), held by App from
// before the first call and read through the session. A part with a hook of its own, or one that asked the browser itself,
// would miss the answers that settled it, and stay grey on a phone that wrongly says it has no network. Read from the
// source alone.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "apps/tech/src/*.ts", "apps/tech/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "")
  .map((file) => ({ file, source: readFileSync(file, "utf8") }));
const filesWith = (found: RegExp) => FILES.filter(({ source }) => found.test(source)).map(({ file }) => file);

it("asks the browser whether there is a network in one hook alone", () => {
  expect(filesWith(/\bonLine\b/)).toEqual(["apps/tech/src/session.ts"]);
  const { source } = FILES.find(({ file }) => file === "apps/tech/src/session.ts") ?? { source: "" };
  const [before] = source.split("export function useNoNetwork");
  expect(before).not.toMatch(/\bonLine\b/);
});

it("holds that hook in App alone, and calls it there once", () => {
  expect(filesWith(/\buseNoNetwork\(/)).toEqual(["apps/tech/src/App.tsx", "apps/tech/src/session.ts"]);
  const app = FILES.find(({ file }) => file === "apps/tech/src/App.tsx")?.source ?? "";
  expect(app.match(/\buseNoNetwork\(/g)).toHaveLength(1);
});
