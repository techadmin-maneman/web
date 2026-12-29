// What runs before a route reads the request's body from a copy (c.req.raw.clone()), so the key a write is kept under
// (keyedWrite, src/http/idempotency.ts), and the route, find it unread. A route's own reader belongs in src/routes.

import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const SOURCES = [
  "src/app.ts",
  ...readdirSync("src/http", { recursive: true, encoding: "utf8" })
    .map((path) => `src/http/${path.replaceAll("\\", "/")}`)
    .filter((path) => path.endsWith(".ts")),
];
const READS = "(json|text|arrayBuffer|blob|bytes|formData|parseBody)\\s*\\(";
const USES_IT_UP = new RegExp(`\\breq\\s*(\\.raw\\s*)?\\.${READS}|\\breq\\.raw\\s*\\.body\\b|\\bcappedBody\\(`);

it("reads the request's body only from a copy before a route runs", () => {
  expect(SOURCES.filter((path) => USES_IT_UP.test(readFileSync(path, "utf8")))).toEqual([]);
});
