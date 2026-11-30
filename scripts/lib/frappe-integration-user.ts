// The console's own user on the Frappe HR site (docs/hr/frappe-hr-design.md, "Security"): HR Manager, HR User, Leave
// Approver and Console integration, which may take back a line of pay it made, never System Manager, signing the
// Worker's calls with an API key of its own. Its key is written to a file
// git ignores (`.env.frappe-worker`), never printed, for scripts/ops/put-frappe-secrets.ts to set on the Worker.

import { writeFileSync } from "node:fs";
import type { FrappeDoc, FrappeScriptClient } from "./frappe-client.ts";
import { CONSOLE_ROLE } from "./frappe-setup-plan.ts";

export const INTEGRATION_ROLES = ["HR Manager", "HR User", "Leave Approver", CONSOLE_ROLE] as const;

export type IntegrationOutcome = "same" | "created" | "keyed" | "roles";

/**
 * Makes the user where it is missing, gives it the roles it lacks, and, where it has no key yet or `newKey` asks, a new
 * key, written to `keyFile`. A key already made cannot be read back, so a new one replaces it.
 */
export async function ensureIntegrationUser(
  site: FrappeScriptClient,
  email: string,
  options: { readonly check: boolean; readonly newKey: boolean; readonly keyFile: string; readonly url: string },
): Promise<IntegrationOutcome[]> {
  const done: IntegrationOutcome[] = [];
  let user = await site.doc("User", email);
  if (user === null) {
    done.push("created");
    if (options.check) return done;
    user = await site.insert("User", {
      email,
      first_name: "Console",
      last_name: "integration",
      user_type: "System User",
      send_welcome_email: 0,
      roles: INTEGRATION_ROLES.map((role) => ({ role })),
    });
  }
  const held = new Set(((user.roles as FrappeDoc[] | undefined) ?? []).map((row) => row.role));
  const missing = INTEGRATION_ROLES.filter((role) => !held.has(role));
  if (missing.length > 0 && !done.includes("created")) {
    done.push("roles");
    if (!options.check) {
      await site.update("User", email, { roles: [...held, ...missing].map((role) => ({ role })) });
    }
  }
  const keyed = typeof user.api_key === "string" && user.api_key !== "";
  if (keyed && !options.newKey) return done.length === 0 ? ["same"] : done;
  done.push("keyed");
  if (options.check) return done;
  const answer = (await site.method("frappe.core.doctype.user.user.generate_keys", { user: email })) as {
    api_secret?: string;
  } | null;
  const apiKey = (await site.doc("User", email))?.api_key;
  if (typeof answer?.api_secret !== "string" || typeof apiKey !== "string") {
    throw new Error("Frappe made no key for the integration user");
  }
  writeFileSync(
    options.keyFile,
    `FRAPPE_URL=${options.url}\nFRAPPE_API_KEY=${apiKey}\nFRAPPE_API_SECRET=${answer.api_secret}\n`,
    { mode: 0o600 },
  );
  return done;
}
