// The Staff page's routes (src/routes/ops/staff.ts): the list narrowed to the viewer's own places, someone added with
// their first role or switched on or off only within the editor's Settings · Team MANAGE, never the last national
// Admin switched off or taken off, the switch only for those who run access, and every change audited under its maker.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { captureLogs, markDatabase, request } from "../helpers.ts";
import { allowToken, enforce, listStaff, opsAs, person, post, token } from "./staff-fixtures.ts";

const OWNER = "owner@maneman.in";
const NCR_ADMIN = "ncr.admin@maneman.in";
const MUMBAI = "mumbai@maneman.in";
/** One who manages the team nationally by one of the business's own roles, not by Admin. */
const TEAM = "team@maneman.in";

interface Book {
  enforced: { on: boolean; set_by: string | null };
  may_run_access: boolean;
  people: { email: string; active: boolean }[];
  service_tokens: { client_id: string }[];
  zones: { name: string; cities: string[] }[];
  cities: string[];
}

const owner = () => opsAs(person(OWNER));
const ncrAdmin = () => opsAs(person(NCR_ADMIN));

const firstRole = (role: string, geography: string, place: string | null = null) => ({ role, geography, place });

const audited = async (action: string) =>
  (
    await env.DB.prepare("SELECT actor, subject_id, detail FROM audit_log WHERE action = ?1 ORDER BY id")
      .bind(action)
      .all<{ actor: string; subject_id: string | null; detail: string | null }>()
  ).results;

const rolesOf = async (email: string) =>
  (
    await env.DB.prepare("SELECT role, geography, place FROM staff_roles WHERE email = ?1 ORDER BY id")
      .bind(email)
      .all()
  ).results;

const refusal = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;

let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await listStaff(OWNER, ["admin:manage:national", "finance:manage:national"]);
  await listStaff(NCR_ADMIN, ["admin:manage:zone:NCR"]);
  await listStaff(MUMBAI, ["growth:act:city:Mumbai"]);
  await allowToken("ci-token.access");
});

describe("GET /api/staff", () => {
  it("lists everyone, the tokens, and the zones with their cities", async () => {
    const book = await (await request(owner(), "/api/staff")).json<Book>();

    expect(book.enforced.on).toBe(false);
    expect(book.may_run_access).toBe(true);
    expect(book.people.map((each) => each.email)).toEqual([MUMBAI, NCR_ADMIN, OWNER]);
    expect(book.service_tokens.map((each) => each.client_id)).toEqual(["ci-token.access"]);
    expect(book.zones).toEqual([{ name: "NCR", cities: ["Gurgaon", "Delhi", "Noida", "Faridabad", "Ghaziabad"] }]);
    expect(book.cities).toContain("Mumbai");
  });

  it("shows a zone's admin, once enforced, only the people in their zone and no service token", async () => {
    await enforce();
    const book = await (await request(ncrAdmin(), "/api/staff")).json<Book>();

    expect(book.people.map((each) => each.email)).toEqual([NCR_ADMIN]);
    expect(book.service_tokens).toEqual([]);
    expect(book.may_run_access).toBe(false);
  });
});

describe("POST /api/staff", () => {
  it("adds a member of staff under their e-mail in lower case, with their first role, audited under the owner", async () => {
    const res = await post(owner(), "/api/staff", {
      email: "Asha.Rao@ManeMan.in",
      active: true,
      first_role: firstRole("care_agent", "national"),
    });

    expect(res.status).toBe(200);
    expect((await res.json<Book>()).people.map((each) => each.email)).toContain("asha.rao@maneman.in");
    expect(await rolesOf("asha.rao@maneman.in")).toEqual([firstRole("care_agent", "national")]);
    expect(await audited("staff.set")).toEqual([
      {
        actor: OWNER,
        subject_id: "asha.rao@maneman.in",
        detail: JSON.stringify({ active: true, role: "care_agent:national", was_listed: false, was_active: false }),
      },
    ]);
  });

  it("asks someone new for a first role, a role there is at a place it may be given, and none of someone listed", async () => {
    const add = (body: object) => post(owner(), "/api/staff", { email: "new@maneman.in", active: true, ...body });
    expect(await refusal(await add({}))).toMatchObject({ code: "invalid_request", fields: ["first_role"] });
    expect(await refusal(await add({ first_role: firstRole("chief", "national") }))).toMatchObject({
      fields: ["first_role.role"],
    });
    expect(await refusal(await add({ first_role: firstRole("viewer", "city", "Atlantis") }))).toMatchObject({
      fields: ["first_role.place"],
    });
    expect(await refusal(await add({ first_role: firstRole("admin", "city", "Gurgaon") }))).toMatchObject({
      fields: ["first_role.place"],
    });
    const listed = await post(owner(), "/api/staff", {
      email: MUMBAI,
      active: true,
      first_role: firstRole("viewer", "national"),
    });
    expect(await refusal(listed)).toMatchObject({ code: "invalid_request", fields: ["first_role"] });
    expect(await audited("staff.set")).toEqual([]);
  });

  describe("once enforced", () => {
    beforeEach(async () => {
      await enforce();
    });

    it("lets a zone's admin add someone within the zone", async () => {
      const res = await post(ncrAdmin(), "/api/staff", {
        email: "noida@maneman.in",
        active: true,
        first_role: firstRole("viewer", "city", "Noida"),
      });
      expect(res.status).toBe(200);
    });

    it("refuses a zone's admin someone beyond the zone, or a switch-off of someone beyond it", async () => {
      const beyond = await post(ncrAdmin(), "/api/staff", {
        email: "pune@maneman.in",
        active: true,
        first_role: firstRole("viewer", "national"),
      });
      expect(beyond.status).toBe(403);
      const off = await post(ncrAdmin(), "/api/staff", { email: MUMBAI, active: false });
      expect(off.status).toBe(403);
      expect(await audited("staff.set")).toEqual([]);
    });
  });

  it("refuses a service token, even before the list is enforced: a person is added by a person", async () => {
    const res = await post(opsAs(token("ci-token.access")), "/api/staff", {
      email: "new@maneman.in",
      active: true,
      first_role: firstRole("viewer", "national"),
    });
    expect(res.status).toBe(403);
    expect(await audited("staff.set")).toEqual([]);
  });

  it("only logs a change beyond the editor's places while the list is not enforced", async () => {
    const res = await post(ncrAdmin(), "/api/staff", { email: MUMBAI, active: false });
    expect(res.status).toBe(200);
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "staff_access_would_refuse", asked: "settings_team:manage:places" }),
    );
  });

  it("switches someone on and off, and never off the last national Admin", async () => {
    expect((await post(owner(), "/api/staff", { email: MUMBAI, active: false })).status).toBe(200);
    expect((await post(owner(), "/api/staff", { email: MUMBAI, active: true })).status).toBe(200);
    await listStaff(TEAM, ["settings_team:manage:national"]);
    const lastOff = await post(opsAs(person(TEAM)), "/api/staff", { email: OWNER, active: false });
    expect(await refusal(lastOff)).toMatchObject({ code: "last_admin" });
    expect(await audited("staff.set")).toHaveLength(2);
  });
});

describe("POST /api/staff/delete", () => {
  it("takes a member of staff off the list with their roles, audited with what they held", async () => {
    const res = await post(owner(), "/api/staff/delete", { email: "Mumbai@ManeMan.in" });

    expect(res.status).toBe(200);
    const book = await res.json<Book>();
    expect(book.people.map((each) => each.email)).toEqual([NCR_ADMIN, OWNER]);
    expect(await rolesOf(MUMBAI)).toEqual([]);
    expect(await audited("staff.delete")).toEqual([
      {
        actor: OWNER,
        subject_id: MUMBAI,
        detail: JSON.stringify({ was_active: true, was_roles: "test-growth-act:city:Mumbai" }),
      },
    ]);
  });

  it("refuses the caller themselves, and a service token", async () => {
    const self = await post(owner(), "/api/staff/delete", { email: OWNER });
    expect(self.status).toBe(403);
    const byToken = await post(opsAs(token("ci-token.access")), "/api/staff/delete", { email: MUMBAI });
    expect(byToken.status).toBe(403);
    expect(await audited("staff.delete")).toEqual([]);
  });

  it("refuses a zone's admin, once enforced, someone beyond the zone", async () => {
    await enforce();
    const res = await post(ncrAdmin(), "/api/staff/delete", { email: MUMBAI });
    expect(res.status).toBe(403);
    expect(await env.DB.prepare("SELECT 1 AS kept FROM staff WHERE email = ?1").bind(MUMBAI).first()).toEqual({
      kept: 1,
    });
  });

  it("answers 404 for an e-mail not on the list", async () => {
    expect((await post(owner(), "/api/staff/delete", { email: "nobody@maneman.in" })).status).toBe(404);
  });
});

describe("POST /api/staff/enforcement", () => {
  it("is switched by a person with Settings · Team MANAGE given nationally, and audited", async () => {
    const res = await post(owner(), "/api/staff/enforcement", { on: true });
    expect(res.status).toBe(200);
    expect((await res.json<Book>()).enforced).toMatchObject({ on: true, set_by: OWNER });
    expect(await audited("staff.enforce")).toEqual([
      { actor: OWNER, subject_id: null, detail: JSON.stringify({ enforced: true }) },
    ]);
  });

  it("is refused to anyone else, even before it is on, so nobody can lock themselves out", async () => {
    expect((await post(ncrAdmin(), "/api/staff/enforcement", { on: true })).status).toBe(403);
    expect((await post(opsAs(token("ci-token.access")), "/api/staff/enforcement", { on: true })).status).toBe(403);
    const mode = await env.DB.prepare("SELECT enforced FROM staff_access_mode").first();
    expect(mode).toEqual({ enforced: 0 });
  });
});

describe("service tokens", () => {
  it("are let in and taken off, each audited", async () => {
    const added = await post(owner(), "/api/staff/service-tokens", { client_id: "audit-tool.access", label: "Audit" });
    expect((await added.json<Book>()).service_tokens.map((each) => each.client_id)).toEqual([
      "audit-tool.access",
      "ci-token.access",
    ]);
    const removed = await post(owner(), "/api/staff/service-tokens/remove", { client_id: "ci-token.access" });
    expect((await removed.json<Book>()).service_tokens.map((each) => each.client_id)).toEqual(["audit-tool.access"]);
    expect((await audited("staff.token_add")).map((entry) => entry.subject_id)).toEqual(["audit-tool.access"]);
    expect((await audited("staff.token_remove")).map((entry) => entry.subject_id)).toEqual(["ci-token.access"]);
  });

  it("are changed only by a person with Settings · Team MANAGE given nationally, even before the list is enforced", async () => {
    const byToken = await post(opsAs(token("ci-token.access")), "/api/staff/service-tokens", {
      client_id: "second-ci.access",
      label: "Planted",
    });
    expect(byToken.status).toBe(403);
    const byZoneAdmin = await post(ncrAdmin(), "/api/staff/service-tokens/remove", { client_id: "ci-token.access" });
    expect(byZoneAdmin.status).toBe(403);
    const tokens = await env.DB.prepare("SELECT client_id FROM staff_service_tokens").all();
    expect(tokens.results).toEqual([{ client_id: "ci-token.access" }]);
    expect(await audited("staff.token_add")).toEqual([]);
  });

  it("answers 404 for a token not listed", async () => {
    const res = await post(owner(), "/api/staff/service-tokens/remove", { client_id: "nobody.access" });
    expect(res.status).toBe(404);
  });
});
