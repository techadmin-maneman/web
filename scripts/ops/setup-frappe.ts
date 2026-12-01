// Sets up the Frappe HR site as docs/hr/frappe-hr-design.md describes (scripts/lib/frappe-setup-plan.ts holds what it
// must hold). It changes only what differs, so it is safe to run again.
//
//   node --env-file=.env.frappe scripts/ops/setup-frappe.ts --check   read-only: what it would change
//   node --env-file=.env.frappe scripts/ops/setup-frappe.ts           changes it
//
// --integration-user <email> makes the console's own Frappe user and its key (scripts/lib/frappe-integration-user.ts),
// and --new-key makes it a new key. --staging-hook <url> and --production-hook <url> add each console's webhooks,
// signed with FRAPPE_WEBHOOK_SECRET.
//
// `.env.frappe` holds FRAPPE_URL, FRAPPE_API_KEY and FRAPPE_API_SECRET of a System Manager (docs/env-files.md). No
// secret is printed.
//
// Leave is given by period: each active employee gets a period's policy once the period has begun, and the first
// period, December 2026, at once. Run it again on or after 1 January 2027, so 2027's allocation carries December's
// privilege leave over.

import { parseArgs } from "node:util";
import { frappeScriptClient, FrappeRefused, type FrappeDoc } from "../lib/frappe-client.ts";
import { ensureIntegrationUser } from "../lib/frappe-integration-user.ts";
import { requiredEnv } from "../lib/zoho-script-client.ts";
import {
  APPROVER_PROFILE,
  CONSOLE_ROLE,
  frappeSetupPlan,
  PAYROLL_APPROVER,
  type DocStep,
} from "../lib/frappe-setup-plan.ts";

const { values: options } = parseArgs({
  options: {
    check: { type: "boolean", default: false },
    "integration-user": { type: "string" },
    "new-key": { type: "boolean", default: false },
    "staging-hook": { type: "string" },
    "production-hook": { type: "string" },
  },
});
const check = options.check;

const COMPANY = "Mane Man";
const site = frappeScriptClient();
const plan = frappeSetupPlan({
  company: COMPANY,
  abbr: "MM",
  cities: ["Gurgaon", "Delhi", "Noida", "Ghaziabad"],
  hooks: { staging: options["staging-hook"] ?? null, production: options["production-hook"] ?? null },
});

let failures = 0;
function report(outcome: "same" | "create" | "update" | "remove" | "FAIL", what: string, detail = ""): void {
  if (outcome === "FAIL") failures += 1;
  console.log(`${outcome.padEnd(6)}  ${what}${detail === "" ? "" : `: ${detail}`}`);
}

/** Runs a change unless checking; a refusal is reported with Frappe's reason. */
async function change(
  what: string,
  outcome: "create" | "update" | "remove",
  detail: string,
  act: () => Promise<unknown>,
) {
  if (check) {
    report(outcome, what, detail);
    return;
  }
  try {
    await act();
    report(outcome, what, detail);
  } catch (error) {
    report("FAIL", what, error instanceof FrappeRefused ? error.message : String(error));
  }
}

function sameValue(want: unknown, have: unknown): boolean {
  if (Array.isArray(want)) {
    const rows = Array.isArray(have) ? (have as FrappeDoc[]) : [];
    return (
      want.length === rows.length && want.every((row, i) => sameFields(row as FrappeDoc, rows[i] ?? {}).length === 0)
    );
  }
  if (typeof want === "number") return Number(have ?? 0) === want;
  if (want === null) return have === null || have === undefined || have === "";
  return text(have) === text(want);
}

/** A scalar as Frappe's JSON gives it, as text; anything else as nothing. */
function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

/** The fields of `want` that `have` does not match. */
function sameFields(want: FrappeDoc, have: FrappeDoc): string[] {
  return Object.keys(want).filter((key) => !sameValue(want[key], have[key]));
}

async function found(step: DocStep): Promise<FrappeDoc | null> {
  if (step.name !== undefined) return site.doc(step.doctype, step.name);
  const [name] = await site.names(step.doctype, step.match ?? {});
  return name === undefined ? null : site.doc(step.doctype, name);
}

async function apply(step: DocStep): Promise<void> {
  const what = `${step.doctype} ${step.name ?? Object.values(step.match ?? {}).join(" ")}`;
  const have = await found(step);
  if (have === null) {
    // Doctypes named by a prompt take the name from __newname; the others ignore it.
    const named = step.name === undefined ? step.doc : { ...step.doc, name: step.name, __newname: step.name };
    // A webhook is signed with the secret the Worker checks; Frappe never gives it back, so it is set once, here.
    const doc = step.doctype === "Webhook" ? { ...named, webhook_secret: requiredEnv("FRAPPE_WEBHOOK_SECRET") } : named;
    return change(what, "create", step.submit === true ? "and submit" : "", async () => {
      const made = await site.insert(step.doctype, doc);
      if (step.submit === true) await site.submit(step.doctype, String(made.name));
    });
  }
  const differs = sameFields(step.doc, have);
  const name = String(have.name);
  if (differs.length > 0 && Number(have.docstatus) === 1) {
    report("FAIL", what, `submitted, and differs in ${differs.join(", ")}: amend it by hand`);
    return;
  }
  if (differs.length > 0) {
    await change(what, "update", differs.join(", "), () => site.update(step.doctype, name, step.doc));
  }
  if (step.submit === true && Number(have.docstatus) === 0) {
    return change(what, "update", "submit", () => site.submit(step.doctype, name));
  }
  if (differs.length === 0) report("same", what);
}

/** The 2027 Gurgaon list the site began with is the office's list for 2027. */
async function renameOfficeList(): Promise<void> {
  const old = await site.doc("Holiday List", "Mane Man Gurgaon holiday list");
  if (old === null) return;
  if ((await site.doc("Holiday List", "Office 2027")) !== null) {
    report("FAIL", "Holiday List Office 2027", "both exist");
    return;
  }
  await change("Holiday List Mane Man Gurgaon holiday list", "update", "renamed Office 2027", () =>
    site.rename("Holiday List", "Mane Man Gurgaon holiday list", "Office 2027"),
  );
}

/** A document of the doctype no employee names, and not one to keep, is removed. */
async function removeUnused(doctype: string, field: string, keep: readonly string[], filters = {}): Promise<void> {
  const used = new Set((await site.list("Employee", [field])).map((row) => text(row[field])));
  for (const name of await site.names(doctype, filters)) {
    if (keep.includes(name) || used.has(name)) continue;
    await change(`${doctype} ${name}`, "remove", "unused", () => site.remove(doctype, name));
  }
}

async function settings(): Promise<void> {
  for (const step of plan.settings) {
    const have = (await site.doc(step.doctype, step.doctype)) ?? {};
    const differs = sameFields(step.doc, have);
    if (differs.length === 0) report("same", step.doctype);
    else
      await change(step.doctype, "update", differs.join(", "), () => site.update(step.doctype, step.doctype, step.doc));
  }
  for (const role of plan.twoFactorRoles) {
    const have = await site.doc("Role", role);
    if (have === null || Number(have.two_factor_auth) === 1) continue;
    await change(`Role ${role}`, "update", "two-factor sign-in", () =>
      site.update("Role", role, { two_factor_auth: 1 }),
    );
  }
}

const PERMISSIONS = "frappe.core.page.permission_manager.permission_manager";
interface Rule {
  role: string;
  permlevel: number;
  if_owner: number;
  [ptype: string]: unknown;
}
const rulesOf = async (doctype: string): Promise<Rule[]> =>
  ((await site.method(`${PERMISSIONS}.get_permissions`, { doctype })) as Rule[] | null) ?? [];
const setRule = (doctype: string, rule: Pick<Rule, "role" | "permlevel" | "if_owner">, ptype: string, value: 0 | 1) =>
  site.method(`${PERMISSIONS}.update`, {
    doctype,
    role: rule.role,
    permlevel: rule.permlevel,
    ptype,
    value,
    if_owner: rule.if_owner,
  });

/** Frappe keeps one rule a doctype at least: System Manager keeps reading what exists, and nobody makes more. */
async function closeToEveryone(doctype: string): Promise<void> {
  const rules = await rulesOf(doctype);
  const manager = { role: "System Manager", permlevel: 0, if_owner: 0 };
  if (!rules.some((r) => r.role === manager.role && r.permlevel === 0)) {
    await change(`${doctype} System Manager`, "create", "read only", async () => {
      await site.method(`${PERMISSIONS}.add`, { parent: doctype, role: manager.role, permlevel: 0 });
      await setRule(doctype, manager, "read", 1);
    });
  }
  for (const rule of rules) {
    if (rule.role === manager.role && rule.permlevel === 0) {
      for (const ptype of ["write", "create", "submit", "cancel", "delete", "amend"].filter(
        (p) => Number(rule[p]) === 1,
      )) {
        await change(`${doctype} System Manager`, "update", `no ${ptype}`, () => setRule(doctype, rule, ptype, 0));
      }
      continue;
    }
    await change(`${doctype} ${rule.role} (level ${String(rule.permlevel)})`, "remove", "closed", () =>
      site.method(`${PERMISSIONS}.remove`, {
        doctype,
        role: rule.role,
        permlevel: rule.permlevel,
        if_owner: rule.if_owner,
      }),
    );
  }
}

async function expensesOff(): Promise<void> {
  for (const doctype of plan.closedToEveryone) await closeToEveryone(doctype);
  const workspace = await site.doc("Workspace", "Expenses");
  if (workspace !== null && Number(workspace.is_hidden) !== 1) {
    await change("Workspace Expenses", "update", "hidden", () =>
      site.update("Workspace", "Expenses", { is_hidden: 1 }),
    );
  }
  const approver = await site.doc("Role", "Expense Approver");
  if (approver !== null && Number(approver.disabled) !== 1) {
    await change("Role Expense Approver", "update", "disabled", () =>
      site.update("Role", "Expense Approver", { disabled: 1 }),
    );
  }
}

/**
 * What the console's own role may do beyond HR's, as the plan grants it (scripts/lib/frappe-setup-plan.ts): its row is
 * "only if creator", so it reaches the lines its own user made and never one HR entered by hand.
 */
async function consoleGrants(): Promise<void> {
  for (const { doctype, grant } of plan.consoleGrants) {
    const rules = await rulesOf(doctype);
    const row = (ifOwner: number) =>
      rules.find((r) => r.role === CONSOLE_ROLE && r.permlevel === 0 && r.if_owner === ifOwner);
    const held = row(1);
    if (held === undefined) {
      const open = row(0);
      await change(
        `${doctype} ${CONSOLE_ROLE}`,
        open === undefined ? "create" : "update",
        "only if creator",
        async () => {
          if (open === undefined) {
            await site.method(`${PERMISSIONS}.add`, { parent: doctype, role: CONSOLE_ROLE, permlevel: 0 });
          }
          await setRule(doctype, { role: CONSOLE_ROLE, permlevel: 0, if_owner: 0 }, "if_owner", 1);
        },
      );
    }
    const rule = { role: CONSOLE_ROLE, permlevel: 0, if_owner: 1 };
    for (const ptype of grant.filter((p) => held === undefined || Number(held[p]) !== 1)) {
      await change(`${doctype} ${CONSOLE_ROLE}`, "update", ptype, () => setRule(doctype, rule, ptype, 1));
    }
  }
}

/** What the console's own role reads whoever made it (the plan's consoleReads): read, and nothing more. */
async function consoleReads(): Promise<void> {
  const rule = { role: CONSOLE_ROLE, permlevel: 0, if_owner: 0 };
  for (const { doctype } of plan.consoleReads) {
    const held = (await rulesOf(doctype)).find((r) => r.role === CONSOLE_ROLE && r.permlevel === 0 && r.if_owner === 0);
    if (held === undefined) {
      await change(`${doctype} ${CONSOLE_ROLE}`, "create", "read only", async () => {
        await site.method(`${PERMISSIONS}.add`, { parent: doctype, role: CONSOLE_ROLE, permlevel: 0 });
        await setRule(doctype, rule, "read", 1);
      });
    } else if (Number(held.read) !== 1) {
      await change(`${doctype} ${CONSOLE_ROLE}`, "update", "read", () => setRule(doctype, rule, "read", 1));
    }
  }
}

async function approverOnly(owner: string): Promise<void> {
  for (const { doctype, grant, takenFrom } of plan.approverOnly) {
    const rules = await rulesOf(doctype);
    const approver = { role: PAYROLL_APPROVER, permlevel: 0, if_owner: 0 };
    const held = rules.find((r) => r.role === PAYROLL_APPROVER && r.permlevel === 0);
    if (held === undefined) {
      await change(`${doctype} ${PAYROLL_APPROVER}`, "create", "", () =>
        site.method(`${PERMISSIONS}.add`, { parent: doctype, role: PAYROLL_APPROVER, permlevel: 0 }),
      );
    }
    for (const ptype of grant.filter((p) => held === undefined || Number(held[p]) !== 1)) {
      await change(`${doctype} ${PAYROLL_APPROVER}`, "update", ptype, () => setRule(doctype, approver, ptype, 1));
    }
    for (const rule of rules.filter((r) => takenFrom.includes(r.role) && r.permlevel === 0)) {
      for (const ptype of ["submit", "cancel"].filter((p) => Number(rule[p]) === 1)) {
        await change(`${doctype} ${rule.role}`, "update", `no ${ptype}`, () => setRule(doctype, rule, ptype, 0));
      }
    }
  }
  // Submitting the run's payslips is done from the Payroll Entry, which the approver must be able to open.
  const entryRules = await rulesOf("Payroll Entry");
  const onEntry = entryRules.find((r) => r.role === PAYROLL_APPROVER && r.permlevel === 0);
  if (onEntry === undefined) {
    await change(`Payroll Entry ${PAYROLL_APPROVER}`, "create", "read, write", async () => {
      await site.method(`${PERMISSIONS}.add`, { parent: "Payroll Entry", role: PAYROLL_APPROVER, permlevel: 0 });
      const rule = { role: PAYROLL_APPROVER, permlevel: 0, if_owner: 0 };
      await setRule("Payroll Entry", rule, "read", 1);
      await setRule("Payroll Entry", rule, "write", 1);
    });
  }
  await giveApproverTo(owner);
}

/**
 * The site's System Manager running this approves payroll alone. A user's roles come from their role profiles, which overwrite roles given directly, so the
 * approver role is a profile of its own beside theirs, never added to a profile someone else could share.
 */
async function giveApproverTo(owner: string): Promise<void> {
  const user = await site.doc("User", owner);
  const profiles = (user?.role_profiles as FrappeDoc[] | undefined) ?? [];
  if ((user?.roles as FrappeDoc[] | undefined)?.some((r) => r.role === PAYROLL_APPROVER) === true) return;
  if (profiles.length === 0) {
    const roles = (user?.roles as FrappeDoc[] | undefined) ?? [];
    return change(`User ${owner}`, "update", PAYROLL_APPROVER, () =>
      site.update("User", owner, { roles: [...roles.map((r) => ({ role: r.role })), { role: PAYROLL_APPROVER }] }),
    );
  }
  await change(`User ${owner}`, "update", `role profile ${APPROVER_PROFILE}`, () =>
    site.update("User", owner, {
      role_profiles: [...profiles.map((p) => ({ role_profile: p.role_profile })), { role_profile: APPROVER_PROFILE }],
    }),
  );
}

/** The site's first policy, under the title as the site spells it: nobody holds it, and the company's replaces it. */
async function retireFirstPolicy(): Promise<void> {
  for (const name of await site.names("Leave Policy", { title: "Corproate leave policy", docstatus: 1 })) {
    if ((await site.names("Leave Policy Assignment", { leave_policy: name, docstatus: 1 })).length > 0) {
      report("FAIL", `Leave Policy ${name}`, "assigned to someone; cancel it by hand");
      continue;
    }
    await change(`Leave Policy ${name}`, "update", "cancelled", () => site.cancel("Leave Policy", name));
  }
}

/** Each active employee holds each period's policy once the period has begun, and the first period's from today. */
async function assignLeave(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const policies: readonly [string, string, boolean][] = [
    ["2026-12-01", "Company leave policy, December 2026", false],
    ["2027-01-01", "Company leave policy", true],
  ];
  const employees = await site.names("Employee", { status: "Active", company: COMPANY });
  for (const [from, title, carryForward] of policies) {
    if (from > today && from !== "2026-12-01") continue;
    const [period] = await site.names("Leave Period", { from_date: from, company: COMPANY });
    const [policy] = await site.names("Leave Policy", { title, docstatus: 1 });
    if (period === undefined || policy === undefined) continue;
    for (const employee of employees) {
      if ((await site.names("Leave Policy Assignment", { employee, leave_period: period, docstatus: 1 })).length > 0)
        continue;
      await change(`Leave Policy Assignment ${employee} ${from}`, "create", title, async () => {
        const made = await site.insert("Leave Policy Assignment", {
          employee,
          company: COMPANY,
          leave_policy: policy,
          assignment_based_on: "Leave Period",
          leave_period: period,
          carry_forward: carryForward ? 1 : 0,
        });
        await site.submit("Leave Policy Assignment", String(made.name));
      });
    }
  }
}

const owner = String(await site.method("frappe.auth.get_logged_user"));
console.log(`${site.site}, as ${owner}${check ? " (check only)" : ""}\n`);

await renameOfficeList();
for (const step of plan.docs) await apply(step);
await retireFirstPolicy();
await removeUnused(
  "Department",
  "department",
  plan.departments.map((d) => `${d} - MM`),
  { company: COMPANY },
);
await removeUnused("Designation", "designation", plan.designations);
await removeUnused("Employment Type", "employment_type", plan.employmentTypes);
await settings();
await expensesOff();
await approverOnly(owner);
await consoleGrants();
await consoleReads();
await assignLeave();
const integration = options["integration-user"];
if (integration !== undefined) {
  const done = await ensureIntegrationUser(site, integration, {
    check,
    newKey: options["new-key"],
    keyFile: ".env.frappe-worker",
    url: requiredEnv("FRAPPE_URL"),
  });
  const outcomes = { same: "same", created: "create", roles: "update", keyed: "update" } as const;
  for (const outcome of done) report(outcomes[outcome], `User ${integration}`, outcome);
}

console.log(failures === 0 ? "\nFrappe HR is set up" : `\n${String(failures)} problem(s) on the site`);
process.exit(failures === 0 ? 0 : 1);
