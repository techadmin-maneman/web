// What a route module may import of the other routes (docs/architecture.md): shared schemas from src/routes/schemas/,
// and the parts of its own module (tech/jobs.ts and its jobs.*.ts, ops/stock.ts and its stock.places.ts, stock.transit.ts, stock.units.ts and stock.movements.ts, the public
// forms and public/forms.ts). One route reaching into another's file for a schema or a helper ties the two surfaces
// together. The baseline is today's, and it only shrinks: a schema moves to schemas/, a helper to the domain or http/.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path/posix";
import { describe, expect, it } from "vitest";

const BASELINE = [
  "src/routes/ops/client-record.ts -> src/routes/client/payments.ts",
  "src/routes/ops/client-record.ts -> src/routes/ops/client-referral.ts",
  "src/routes/ops/client-pieces.ts -> src/routes/tech/pieces.ts",
  "src/routes/ops/profile.ts -> src/routes/ops/erasure.ts",
  "src/routes/public/referral-landing.ts -> src/routes/public/consultations.ts",
  "src/routes/public/tryon-result.ts -> src/routes/public/tryon-generate.ts",
  "src/routes/tech/jobs.schemas.ts -> src/routes/tech/pieces.ts",
];

/** The module a file belongs to: tech/jobs.steps.ts is part of tech/jobs.ts. */
const moduleOf = (file: string) =>
  file.replace(
    /\.(account|add-ons|answer|call-facts|claims|close-notes|done|fit-approval|fit-today|items|making|movements|outcome|own-patch|photos|piece|places|profile|read|receipts|record|routes|schemas|scorecard|service-instead|sign-off|steps|tests|transit|tries|units|updates|written|snooze)\.ts$/,
    ".ts",
  );

/** The two public forms share public/forms.ts, which is theirs alone. */
const SHARED_WITHIN = new Map([
  ["src/routes/public/forms.ts", ["src/routes/public/consultations.ts", "src/routes/public/referral-landing.ts"]],
]);

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return filesUnder(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

const IMPORT = /^(?:import|export)\s+(?:type\s+)?[^;]*?from\s+"(\.[^"]+)";/gms;

/** A surface's list of the routes it registers, which imports each of them and is none itself. */
const REGISTRIES = new Set(["src/routes/ops/routes.ts"]);

const reaching = filesUnder("src/routes")
  .filter((from) => !REGISTRIES.has(from))
  .flatMap((from) =>
    [...readFileSync(from, "utf8").matchAll(IMPORT)]
      .map((match) => normalize(join(dirname(from), match[1] ?? "")))
      .filter((to) => to.startsWith("src/routes/") && !to.startsWith("src/routes/schemas/"))
      .filter((to) => moduleOf(to) !== moduleOf(from) && !(SHARED_WITHIN.get(to) ?? []).includes(from))
      .map((to) => `${from} -> ${to}`),
  );

describe("a route module", () => {
  it("imports of other routes only their shared schemas", () => {
    expect(reaching.filter((edge) => !BASELINE.includes(edge))).toEqual([]);
  });

  it("keeps no baseline entry that has since gone, so the baseline only shrinks", () => {
    expect(BASELINE.filter((edge) => !reaching.includes(edge))).toEqual([]);
  });
});
