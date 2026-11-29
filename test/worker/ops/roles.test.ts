// Roles (src/routes/ops/roles.ts, docs/decisions/0335-roles.md): the business's own roles shaped by a national Admin,
// roles given and taken where the giver's Admin MANAGE reaches, the last national Admin role kept, each change audited,
// and the roles proposed from each person's grants for the switch.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase } from "../helpers.ts";
import { allowToken, enforce, listStaff, opsAs, person, post, token } from "./staff-fixtures.ts";

const OWNER = "owner@maneman.in";
const GURGAON_ADMIN = "gurgaon.admin@maneman.in";
const ASHA = "asha@maneman.in";

const owner = () => opsAs(person(OWNER));
const gurgaonAdmin = () => opsAs(person(GURGAON_ADMIN));

const send = (app: ReturnType<typeof opsAs>, method: string, path: string, body?: unknown) =>
  Promise.resolve(
    app.request(
      `https://maneman.test${path}`,
      {
        method,
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    ),
  );

type Book = {
  custom: { id: string; name: string; levels: Record<string, string> }[];
  held: { id: number; email: string; role: string; geography: string; place: string | null }[];
  model: string;
};

const errorCode = async (res: Response) => (await res.json<{ error: { code: string } }>()).error.code;
const audited = async (action: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?1").bind(action).first<{ n: number }>())
    ?.n ?? 0;

beforeEach(async () => {
  await markDatabase();
  await listStaff(OWNER, ["admin:manage:national"]);
  await listStaff(GURGAON_ADMIN, ["admin:manage:city:Gurgaon"]);
  await listStaff(ASHA, ["customer_care:act:national"]);
  await enforce();
});

describe("the business's own roles", () => {
  it("are added, changed and deleted by a national Admin, each audited", async () => {
    const added = await post(owner(), "/api/roles", { name: "Field lead", levels: { dispatch: "manage" } });
    expect(added.status).toBe(201);
    const id = (await added.json<Book>()).custom[0]?.id ?? "";
    expect(
      (await send(owner(), "PATCH", `/api/roles/${id}`, { name: "Field lead", levels: { dispatch: "act" } })).status,
    ).toBe(200);
    const read = await (await send(owner(), "GET", "/api/roles")).json<Book>();
    expect(read.custom).toEqual([{ id, name: "Field lead", levels: { dispatch: "act" } }]);
    expect(read.model).toBe("grants");
    expect((await send(owner(), "DELETE", `/api/roles/${id}`)).status).toBe(204);
    expect([await audited("role.add"), await audited("role.change"), await audited("role.delete")]).toEqual([1, 1, 1]);
  });

  it("are shaped by nobody short of a national Admin, and never under a built-in role's name", async () => {
    expect(await errorCode(await post(gurgaonAdmin(), "/api/roles", { name: "Mine", levels: {} }))).toBe(
      "not_permitted",
    );
    expect(await errorCode(await post(owner(), "/api/roles", { name: "finance", levels: {} }))).toBe("code_exists");
  });

  it("asks before deleting one somebody holds, then takes it back from them", async () => {
    const id =
      (await (await post(owner(), "/api/roles", { name: "Field lead", levels: { dispatch: "act" } })).json<Book>())
        .custom[0]?.id ?? "";
    await post(owner(), "/api/staff/roles", { email: ASHA, role: id, geography: "national", place: null });
    expect(await errorCode(await send(owner(), "DELETE", `/api/roles/${id}`))).toBe("in_use");
    expect((await send(owner(), "DELETE", `/api/roles/${id}?confirm=true`)).status).toBe(204);
    const after = await (await send(owner(), "GET", "/api/roles")).json<Book>();
    expect(after.held.filter((held) => held.role === id)).toEqual([]);
  });
});

describe("a role given and taken back", () => {
  it("is given where the giver's Admin MANAGE reaches, and refused beyond it", async () => {
    const given = await post(gurgaonAdmin(), "/api/staff/roles", {
      email: ASHA,
      role: "care_agent",
      geography: "city",
      place: "Gurgaon",
    });
    expect(given.status).toBe(200);
    expect(await audited("staff.role_give")).toBe(1);
    const beyond = await post(gurgaonAdmin(), "/api/staff/roles", {
      email: ASHA,
      role: "care_agent",
      geography: "national",
      place: null,
    });
    expect(await errorCode(beyond)).toBe("not_permitted");
  });

  it("names a role and a place that exist, and a person on the list", async () => {
    const role = { geography: "national", place: null };
    expect(await errorCode(await post(owner(), "/api/staff/roles", { email: ASHA, role: "chief", ...role }))).toBe(
      "invalid_request",
    );
    expect(
      await errorCode(
        await post(owner(), "/api/staff/roles", { email: ASHA, role: "viewer", geography: "city", place: "Atlantis" }),
      ),
    ).toBe("invalid_request");
    expect(
      await errorCode(await post(owner(), "/api/staff/roles", { email: "nobody@maneman.in", role: "viewer", ...role })),
    ).toBe("not_found");
  });

  it("keeps the last Admin role held nationally, and takes back any other", async () => {
    await post(owner(), "/api/staff/roles", { email: OWNER, role: "admin", geography: "national", place: null });
    await post(owner(), "/api/staff/roles", { email: ASHA, role: "viewer", geography: "national", place: null });
    const book = await (await send(owner(), "GET", "/api/roles")).json<Book>();
    const admin = book.held.find((held) => held.role === "admin")?.id;
    const viewer = book.held.find((held) => held.role === "viewer")?.id;
    expect(await errorCode(await post(owner(), "/api/staff/roles/take", { id: admin }))).toBe("last_admin");
    expect((await post(owner(), "/api/staff/roles/take", { id: viewer })).status).toBe(200);
    expect(await audited("staff.role_take")).toBe(1);
  });

  it("goes with a member of staff taken off the list", async () => {
    await post(owner(), "/api/staff/roles", { email: ASHA, role: "viewer", geography: "national", place: null });
    expect((await post(owner(), "/api/staff/delete", { email: ASHA })).status).toBe(200);
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM staff_roles WHERE email = ?1")
      .bind(ASHA)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
});

describe("the switch from grants", () => {
  it("proposes each person's nearest built-in roles from their grants, for a national Admin", async () => {
    const res = await send(owner(), "GET", "/api/access/proposal");
    const { people } = await res.json<{
      people: { email: string; roles: { role: string; place: string | null }[] }[];
    }>();
    expect(people.find((each) => each.email === GURGAON_ADMIN)?.roles).toEqual([
      { role: "city_manager", geography: "city", place: "Gurgaon" },
    ]);
    expect(people.find((each) => each.email === ASHA)?.roles).toEqual([
      { role: "care_agent", geography: "national", place: null },
    ]);
    expect(await errorCode(await send(gurgaonAdmin(), "GET", "/api/access/proposal"))).toBe("not_permitted");
  });
});

describe("while the Staff list is not enforced", () => {
  beforeEach(async () => {
    await env.DB.prepare("UPDATE staff_access_mode SET enforced = 0 WHERE id = 1").run();
    await allowToken("ci");
  });

  it("lets no service token shape a role, give one or take one back", async () => {
    const ci = () => opsAs(token("ci"));
    expect(await errorCode(await post(ci(), "/api/roles", { name: "Token's", levels: {} }))).toBe("not_permitted");
    const id = (await (await post(owner(), "/api/roles", { name: "Field lead", levels: {} })).json<Book>()).custom[0]
      ?.id;
    expect(await errorCode(await send(ci(), "PATCH", `/api/roles/${id ?? ""}`, { name: "Wider", levels: {} }))).toBe(
      "not_permitted",
    );
    expect(await errorCode(await send(ci(), "DELETE", `/api/roles/${id ?? ""}`))).toBe("not_permitted");
    const give = { email: ASHA, role: "viewer", geography: "national", place: null };
    expect(await errorCode(await post(ci(), "/api/staff/roles", give))).toBe("not_permitted");
    await post(owner(), "/api/staff/roles", give);
    const held = (await (await send(owner(), "GET", "/api/roles")).json<Book>()).held[0]?.id;
    expect(await errorCode(await post(ci(), "/api/staff/roles/take", { id: held }))).toBe("not_permitted");
    expect(await errorCode(await send(ci(), "GET", "/api/access/proposal"))).toBe("not_permitted");
  });
});

describe("the roles read, given and audited", () => {
  it("shows a city's Admin only the roles held in their own places", async () => {
    for (const place of [null, "Delhi", "Gurgaon"]) {
      const geography = place === null ? "national" : "city";
      await post(owner(), "/api/staff/roles", { email: ASHA, role: "viewer", geography, place });
    }
    const seen = (await (await send(gurgaonAdmin(), "GET", "/api/roles")).json<Book>()).held;
    expect(seen.map((held) => held.place)).toEqual(["Gurgaon"]);
  });

  it("gives Admin only nationally, and a City or Zone manager only at a city or a zone", async () => {
    const give = (role: string, geography: string, place: string | null) =>
      post(owner(), "/api/staff/roles", { email: ASHA, role, geography, place });
    expect(await errorCode(await give("admin", "city", "Gurgaon"))).toBe("invalid_request");
    expect(await errorCode(await give("city_manager", "national", null))).toBe("invalid_request");
    expect(await errorCode(await give("zone_manager", "city", "Gurgaon"))).toBe("invalid_request");
    expect((await give("city_manager", "city", "Gurgaon")).status).toBe(200);
  });

  it("audits a role given once, however often it is given again, and what a role was before it changed", async () => {
    const give = { email: ASHA, role: "viewer", geography: "national", place: null };
    await post(owner(), "/api/staff/roles", give);
    await post(owner(), "/api/staff/roles", give);
    expect(await audited("staff.role_give")).toBe(1);
    const id = (
      await (await post(owner(), "/api/roles", { name: "Field lead", levels: { dispatch: "view" } })).json<Book>()
    ).custom[0]?.id;
    await send(owner(), "PATCH", `/api/roles/${id ?? ""}`, { name: "Field lead", levels: { dispatch: "manage" } });
    const detail = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'role.change'").first<{
      detail: string;
    }>();
    expect(JSON.parse(detail?.detail ?? "{}")).toMatchObject({
      levels: "dispatch:manage",
      was_levels: "dispatch:view",
    });
  });
});

describe("a member of staff taken off the list", () => {
  it("is taken off only where the caller reaches every role they hold, and never with the last national Admin", async () => {
    await listStaff("lead@maneman.in", ["operations:act:city:Gurgaon"]);
    await post(owner(), "/api/staff/roles", {
      email: "lead@maneman.in",
      role: "viewer",
      geography: "national",
      place: null,
    });
    expect(await errorCode(await post(gurgaonAdmin(), "/api/staff/delete", { email: "lead@maneman.in" }))).toBe(
      "not_permitted",
    );
    await post(owner(), "/api/staff/roles", { email: ASHA, role: "admin", geography: "national", place: null });
    expect(await errorCode(await post(owner(), "/api/staff/delete", { email: ASHA }))).toBe("last_admin");
  });

  it("is audited with each role they held, by role and place", async () => {
    await listStaff("lead@maneman.in", ["operations:act:city:Gurgaon"]);
    await post(owner(), "/api/staff/roles", {
      email: "lead@maneman.in",
      role: "viewer",
      geography: "national",
      place: null,
    });
    await post(owner(), "/api/staff/roles", {
      email: "lead@maneman.in",
      role: "city_manager",
      geography: "city",
      place: "Gurgaon",
    });
    expect((await post(owner(), "/api/staff/delete", { email: "lead@maneman.in" })).status).toBe(200);
    const row = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'staff.delete'").first<{
      detail: string;
    }>();
    expect(JSON.parse(row?.detail ?? "{}")).toMatchObject({ was_roles: "viewer:national;city_manager:city:Gurgaon" });
  });

  it("is switched off or on only where the caller reaches every role they hold, and never off with the last Admin", async () => {
    const lead = (active: boolean) => ({ email: "lead@maneman.in", active, grants: [] });
    await listStaff("lead@maneman.in", []);
    await post(owner(), "/api/staff/roles", {
      email: "lead@maneman.in",
      role: "admin",
      geography: "national",
      place: null,
    });
    expect(await errorCode(await post(owner(), "/api/staff", lead(false)))).toBe("last_admin");
    await post(owner(), "/api/staff/roles", { email: OWNER, role: "admin", geography: "national", place: null });
    expect(await errorCode(await post(gurgaonAdmin(), "/api/staff", lead(false)))).toBe("not_permitted");
    expect((await post(owner(), "/api/staff", lead(false))).status).toBe(200);
    expect(await errorCode(await post(gurgaonAdmin(), "/api/staff", lead(true)))).toBe("not_permitted");
  });
});

describe("the proposal from grants", () => {
  it("gives a national Operations MANAGE the field and the stock without Money, and a place's MANAGE its manager", async () => {
    await listStaff("ops@maneman.in", ["operations:manage:national", "finance:act:national", "growth:view:national"]);
    await listStaff("zone@maneman.in", ["operations:manage:zone:NCR"]);
    const { people } = await (
      await send(owner(), "GET", "/api/access/proposal")
    ).json<{
      people: { email: string; roles: { role: string; geography: string; place: string | null }[] }[];
    }>();
    const rolesOf = (email: string) => people.find((each) => each.email === email)?.roles.map((each) => each.role);
    expect(rolesOf("ops@maneman.in")).toEqual(["dispatcher", "supply_chain", "finance", "viewer"]);
    expect(rolesOf("zone@maneman.in")).toEqual(["zone_manager"]);
    expect(rolesOf(OWNER)).toEqual(["admin"]);
  });
});
