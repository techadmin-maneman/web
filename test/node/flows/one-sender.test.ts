// Each kind of message that waits for a time is written by the engine alone (docs/decisions/0439-the-flow-engine.md):
// no other file that writes messages, or has them written, names one, or a client could be sent it twice.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TIMED_KINDS } from "../../../src/domain/flows/step-kinds.ts";

const WRITES = /INTO outbound_messages|messages\/queued-messages\.ts"|\.\/queued-messages\.ts"/;

/** Files that name one only to say what a message already written reads as it goes. */
const COMPOSE = [
  "src/domain/messages/visit-messages.ts: visit_reminder",
  "src/domain/messages/visit-messages.ts: consultation_soon",
  "src/domain/visits/own-patch-messages.ts: own_patch_nudge",
];

it("leaves every timed kind to the engine", () => {
  const files = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" }).split("\n");
  const kinds = [...new Set<string>(Object.values(TIMED_KINDS))];
  const others = files
    .filter((file) => file.endsWith(".ts") && !file.startsWith("src/domain/flows/"))
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));
  const writers = others.filter(({ text }) => WRITES.test(text));
  expect(writers.length).toBeGreaterThan(5);
  const named = writers.flatMap(({ file, text }) =>
    kinds.filter((kind) => new RegExp(`["'\`]${kind}["'\`]`).test(text)).map((kind) => `${file}: ${kind}`),
  );
  expect(named).toEqual(COMPOSE);
  // Nor is a writer that takes the kind it is given handed one.
  const handed = new RegExp(`kind: ["'](${kinds.join("|")})["']`);
  expect(others.filter(({ text }) => handed.test(text)).map(({ file }) => file)).toEqual([]);
});
