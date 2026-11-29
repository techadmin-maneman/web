// The switch from grants to roles (src/routes/ops/access-switch.ts, docs/decisions/0337-the-switch.md): only a national
// Admin, a person, makes it; Use roles gives the roles confirmed, turns access control on and keeps someone holding
// Admin nationally; grants may decide again for a week; and once roles decide, they open what a person may call.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase } from "../helpers.ts";
import { allowToken, listStaff, opsAs, person, post, token } from "./staff-fixtures.ts";

const OWNER = "owner@maneman.in";
const LEAD = "gurgaon.lead@maneman.in";
const owner = () => opsAs(person(OWNER));

const errorCode = async (res: Response) => (await res.json<{ error: { code: string } }>()).error.code;
const mode = () =>
  env.DB.prepare("SELECT model, enforced, roles_since FROM staff_access_mode WHERE id = 1").first<{
    model: string;
    enforced: number;
    roles_since: string | null;
  }>();

const ADMIN = { email: OWNER, role: "admin", geography: "national", place: null } as const;
const MANAGER = { email: LEAD, role: "city_manager", geography: "city", place: "Gurgaon" } as const;

beforeEach(async () => {
  await markDatabase();
  await listStaff(OWNER, ["admin:manage:national"]);
  await listStaff(LEAD, ["operations:manage:city:Gurgaon"]);
});

describe("the switch to roles", () => {
  it("is made by a national Admin alone, a person, even before the list is enforced", async () => {
    const lead = opsAs(person(LEAD));
    expect((await post(lead, "/api/access/roles", { use: "roles", give: [ADMIN] })).status).toBe(403);
    await allowToken("ci.access");
    expect((await post(opsAs(token("ci.access")), "/api/access/roles", { use: "roles" })).status).toBe(403);
    expect((await mode())?.model).toBe("grants");
  });

  it("gives the roles confirmed, makes roles decide and turns access control on, audited", async () => {
    const res = await post(owner(), "/api/access/roles", { use: "roles", give: [ADMIN, MANAGER] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ model: "roles", enforced: true });
    expect(await mode()).toMatchObject({ model: "roles", enforced: 1 });
    const held = await env.DB.prepare("SELECT email, role FROM staff_roles ORDER BY email").all();
    expect(held.results).toEqual([
      { email: LEAD, role: "city_manager" },
      { email: OWNER, role: "admin" },
    ]);
    const audit = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'access.roles_use'").first<{
      detail: string;
    }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toMatchObject({ was_enforced: false });
    expect((await post(owner(), "/api/access/roles", { use: "roles" })).status).toBe(409);
  });

  it("keeps someone holding Admin nationally, and gives only roles we have at places they may name", async () => {
    const none = await post(owner(), "/api/access/roles", { use: "roles", give: [MANAGER] });
    expect(none.status).toBe(409);
    expect(await errorCode(none)).toBe("last_admin");
    const nationalManager = { ...MANAGER, geography: "national", place: null };
    expect((await post(owner(), "/api/access/roles", { use: "roles", give: [ADMIN, nationalManager] })).status).toBe(
      400,
    );
    expect((await mode())?.model).toBe("grants");
  });

  it("lets grants decide again within a week, access control left on, and not after", async () => {
    await post(owner(), "/api/access/roles", { use: "roles", give: [ADMIN] });
    const back = await post(owner(), "/api/access/roles", { use: "grants" });
    expect(back.status).toBe(200);
    expect(await mode()).toMatchObject({ model: "grants", enforced: 1, roles_since: null });

    await post(owner(), "/api/access/roles", { use: "roles" });
    await env.DB.prepare("UPDATE staff_access_mode SET roles_since = '2026-01-01T00:00:00.000Z' WHERE id = 1").run();
    const late = await post(owner(), "/api/access/roles", { use: "grants" });
    expect(late.status).toBe(409);
    expect(await errorCode(late)).toBe("window_passed");
  });

  it("then opens what a person's roles give, and nothing to someone with none", async () => {
    await post(owner(), "/api/access/roles", { use: "roles", give: [ADMIN, MANAGER] });
    const whoami = async (email: string) =>
      (await opsAs(person(email)).request("https://maneman.test/api/whoami", {}, env)).json<{
        staff: { model: string; may_call: string[] };
      }>();
    const lead = await whoami(LEAD);
    expect(lead.staff.model).toBe("roles");
    expect(lead.staff.may_call).toEqual(expect.arrayContaining(["GET /api/dispatch", "GET /api/conversations"]));
    expect(lead.staff.may_call).not.toContain("GET /api/targets");

    await listStaff("nobody@maneman.in", ["finance:manage:national"]);
    const nobody = await whoami("nobody@maneman.in");
    expect(nobody.staff.may_call).not.toContain("GET /api/payments/ledger");
  });
});
