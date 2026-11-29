// Sets the Worker's Frappe HR secrets in one environment (docs/provisioning.md, step 16): the site, the integration
// user's key from `.env.frappe-worker` (scripts/ops/setup-frappe.ts writes it), and the webhook secret from
// `.env.frappe`. Each value goes to wrangler on its standard input, never on a command line, and is never printed.
//
//   node --env-file=.env.frappe scripts/ops/put-frappe-secrets.ts --env staging

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { requiredEnv } from "../lib/zoho-script-client.ts";

const { values } = parseArgs({ options: { env: { type: "string" } } });
const environment = values.env;
if (environment !== "staging" && environment !== "production") {
  console.error("--env staging or --env production");
  process.exit(2);
}

/** The worker key file's values, by name. */
const worker = Object.fromEntries(
  readFileSync(".env.frappe-worker", "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
) as Record<string, string | undefined>;

const secrets: Record<string, string> = {
  FRAPPE_URL: requiredEnv("FRAPPE_URL", worker),
  FRAPPE_API_KEY: requiredEnv("FRAPPE_API_KEY", worker),
  FRAPPE_API_SECRET: requiredEnv("FRAPPE_API_SECRET", worker),
  FRAPPE_WEBHOOK_SECRET: requiredEnv("FRAPPE_WEBHOOK_SECRET"),
};

let failed = 0;
for (const [name, value] of Object.entries(secrets)) {
  const put = spawnSync("npx", ["wrangler", "secret", "put", name, "--env", environment], {
    input: value,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const ok = put.status === 0;
  if (!ok) failed += 1;
  console.log(
    `${ok ? "set " : "FAIL"}  ${name} (${environment})${ok ? "" : `: wrangler exited ${String(put.status)}`}`,
  );
}
process.exit(failed === 0 ? 0 : 1);
