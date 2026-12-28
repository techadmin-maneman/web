// A value changes in the one step (packages/ui/EditableRow.tsx): no screen of the console opens a dialog in the centre.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const FILES = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.tsx"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.startsWith("apps/ops/src/flows/"));

const CENTRED = 'from "@maneman/ui/Dialog"';
it("opens no dialog in the centre", () => {
  expect(FILES.filter((file) => readFileSync(file, "utf8").includes(CENTRED))).toEqual([]);
});
