// A page of the console gives itself an address by keepAddress (packages/ui/page-address.ts). On a phone a menu, a sheet
// and a drawer have an entry of their own in the history, and one written straight into it went with it as it closed.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Those that write to the history themselves, each with why. */
const THEMSELVES: Readonly<Record<string, string>> = {
  "apps/ops/src/care/open-chat.ts":
    "takes a followed link's chat out of the address before anything opens over the page",
  "apps/ops/src/lib/client-search.ts": "keeps what a search found in the entry shown, and no address",
};

it("is given by keepAddress, but for those that say why not", () => {
  const files = execFileSync("git", ["ls-files", "--", "apps/ops/src/*.ts", "apps/ops/src/*.tsx"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file !== "");
  expect(files.length).toBeGreaterThan(100);
  const write = files.filter((file) => /\bhistory\.(replaceState|pushState)\(/.test(readFileSync(file, "utf8")));
  expect(write).toEqual(Object.keys(THEMSELVES));
});
