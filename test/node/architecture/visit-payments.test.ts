// A payment recorded against a visit may be for the visit itself or for an add-on's own link paid at it
// (docs/decisions/0430-add-ons.md). Each query says which it means, through visitOwnPayment or paidAtVisit in
// src/config/statuses.ts: one asking `kind = 'visit'` by hand would read an add-on's payment as the visit paid.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** `kind = 'visit'`, `kind IN ('visit', …)`, or a payment's kind as not a late fee. */
const BY_HAND = /kind\s*(?:=|IN\s*\()\s*'visit'|kind\s*(?:<>|!=|NOT\s+IN\s*\()\s*'late_fee'/i;

function byHand(text: string): string[] {
  return text
    .split("\n")
    .flatMap((line, index) => (BY_HAND.test(line) ? [`${String(index + 1)}: ${line.trim()}`] : []));
}

const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file.endsWith(".ts") && file !== "src/config/statuses.ts");

describe("the payments a visit is read as paid by", () => {
  it("know a payment's kind asked by hand", () => {
    expect(byHand("WHERE p.kind = 'visit' AND x\nAND kind IN ('visit', 'late_fee')\nAND y.kind <> 'late_fee'")).toEqual(
      ["1: WHERE p.kind = 'visit' AND x", "2: AND kind IN ('visit', 'late_fee')", "3: AND y.kind <> 'late_fee'"],
    );
    expect(byHand("WHERE p.kind = 'late_fee' AND c.kind IN ('cancelled', 'replaced')")).toEqual([]);
  });

  it("are asked for only through src/config/statuses.ts", () => {
    expect(files.flatMap((file) => byHand(readFileSync(file, "utf8")).map((hit) => `${file}:${hit}`))).toEqual([]);
  });
});
