// Tasks' Done view (docs/decisions/0434-task-exits.md): the tasks that left over some days, newest first, how and who
// cleared each; one that left before exits were written by its time alone; narrowed by group, how and who; and a city
// login sees only its own city's. NOW is Monday 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { exitStatement, type TaskExitAct } from "../../../src/domain/ops/task-exits.ts";
import { recordTaskSpans } from "../../../src/domain/ops/task-spans.ts";
import type { Task } from "../../../src/domain/ops/tasks.ts";
import { personalDataStatements } from "../../../src/domain/privacy/erasure-statements.ts";
import type { App } from "../../../src/http/context.ts";
import { DEPARTMENTS } from "../../../src/policy/access.ts";
import type { TaskGroup } from "../../../src/policy/tasks.ts";
import { aPerson, anAddress, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { createLogger } from "../../../src/log.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person } from "./staff-fixtures.ts";

const ROHIT = "11111111-1111-4111-8111-111111115501";
const ZOYA = "11111111-1111-4111-8111-111111115502";
const GONE = "11111111-1111-4111-8111-111111115503";
const TECHNICIAN = "33333333-3333-4333-8333-333333335501";
const PRIYA = "priya.sharma@maneman.in";
const NEHA = "neha.kapoor@maneman.in";

const task = (
  group: TaskGroup,
  id: string,
  who: { id: string; name: string } | null,
  facts = { group } as Task["facts"],
): Task => ({
  id,
  group,
  person: who === null ? null : { ...who, mobile: null },
  visit: null,
  facts,
  detail: who === null ? "Count the Gurgaon stockroom" : null,
  since: "2026-09-18T05:00:00.000Z",
  due: "2026-09-19T05:00:00.000Z",
  episode: "",
  owner: null,
  given: null,
});

const left = (one: Task, act: Omit<TaskExitAct, "at"> & { at: string }) =>
  exitStatement(env.DB, [one], { ...act, at: new Date(act.at) }).run();

interface Done {
  readonly tasks: readonly {
    readonly group: string;
    readonly person: { readonly id: string; readonly name: string; readonly mobile?: string } | null;
    readonly erased: boolean;
    readonly detail: string | null;
    readonly how: string | null;
    readonly reason: string | null;
    readonly by: unknown;
    readonly closed_at: string;
    readonly facts: unknown;
    readonly due: string | null;
  }[];
  readonly truncated: boolean;
  readonly groups: readonly string[];
  readonly staff: readonly string[];
}

const doneFor = async (app: App, query: string): Promise<Done> => {
  const answer = await request(app, `/api/tasks/done?${query}`);
  expect(answer.status).toBe(200);
  return answer.json();
};
const AT = "2026-09-20T05:00:00Z";
const WEEK = "from=2026-09-15&to=2026-09-21";
const everyone = () => appFor("local", fakeDependencies(), {}, "ops");

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  for (const [pincode, area, city] of [
    ["110017", "Saket", "Delhi"],
    ["122018", "Sector 65", "Gurgaon"],
  ] as const) {
    await writeRow("serviceable_pincodes", { pincode, area, city, served: 1 }, {});
  }
  await aPerson({ id: ROHIT, mobile_e164: "+919810005501", name: "Rohit Malhotra" });
  await anAddress(ROHIT, { pincode: "122018" });
  await aPerson({ id: ZOYA, mobile_e164: "+919810005502", name: "Zoya Kapadia" });
  await anAddress(ZOYA, { pincode: "110017" });
  await aPerson({ id: GONE, mobile_e164: "+919810005503", name: "Karan Mehta" });
  await anAddress(GONE, { pincode: "122018" });
  await aTechnician({ id: TECHNICIAN, name: "Imran Qureshi", initials: "IQ", city: "Gurgaon" });

  const rohit = { id: ROHIT, name: "Rohit Malhotra" };
  await left(task("lead_to_contact", "a1", rohit, { group: "lead_to_contact", mobile: "+919810005501" }), {
    how: "call_logged",
    by: PRIYA,
    at: "2026-09-21T05:00:00Z",
  });
  await left(task("lead_chat", "a2", { id: ZOYA, name: "Zoya Kapadia" }), {
    how: "chat_replied",
    by: NEHA,
    at: "2026-09-21T04:00:00Z",
  });
  await left(task("upi_due", "a3", rohit), { how: "payment_recorded", by: "client", at: "2026-09-20T09:00:00Z" });
  await left(task("address_to_confirm", "a4", rohit), {
    how: "visit_done",
    by: `technician:${TECHNICIAN}`,
    at: "2026-09-19T09:00:00Z",
  });
  await left(task("at_risk_client", "a5", rohit), {
    how: "closed",
    reason: "Moved abroad",
    by: PRIYA,
    at: "2026-09-18T09:00:00Z",
  });
  await left(task("lead_follow_up", "a6", rohit), { how: "lapsed", by: null, at: "2026-09-17T09:00:00Z" });
  // Erased by the very action that cleared it: the exit keeps no words of theirs.
  await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind("2026-09-16T08:00:00Z", GONE).run();
  await left(
    task(
      "lead_to_contact",
      "a7",
      { id: GONE, name: "Karan Mehta" },
      { group: "lead_to_contact", mobile: "+919810005503" },
    ),
    {
      how: "erased",
      by: PRIYA,
      at: "2026-09-16T09:00:00Z",
    },
  );
  // Before the week asked about.
  await left(task("lead_to_contact", "a8", rohit), { how: "call_logged", by: PRIYA, at: "2026-09-10T09:00:00Z" });
  // Before exits were written: its span says only when.
  await writeRow(
    "task_spans",
    {
      id: "s1",
      task_group: "kit_request",
      subject_id: "k1",
      episode: "",
      city: "Gurgaon",
      opened_at: "2026-09-14T09:00:00Z",
      closed_at: "2026-09-15T09:00:00Z",
    },
    {},
  );
  // A span its exit closed is listed once, as the exit.
  await writeRow(
    "task_spans",
    {
      id: "s2",
      task_group: "lead_to_contact",
      subject_id: "a1",
      episode: "",
      city: "Gurgaon",
      person_id: ROHIT,
      opened_at: "2026-09-18T05:00:00Z",
      closed_at: "2026-09-21T05:00:00Z",
    },
    {},
  );
});

describe("the tasks done", () => {
  it("lists each that left in the days asked, the newest first, how and who cleared it", async () => {
    const done = await doneFor(everyone(), WEEK);

    expect(done.tasks.map(({ group, how, by }) => ({ group, how, by }))).toEqual([
      { group: "lead_to_contact", how: "call_logged", by: { kind: "staff", email: PRIYA } },
      { group: "lead_chat", how: "chat_replied", by: { kind: "staff", email: NEHA } },
      { group: "upi_due", how: "payment_recorded", by: { kind: "client" } },
      { group: "address_to_confirm", how: "visit_done", by: { kind: "technician", name: "Imran Qureshi" } },
      { group: "at_risk_client", how: "closed", by: { kind: "staff", email: PRIYA } },
      { group: "lead_follow_up", how: "lapsed", by: { kind: "system" } },
      { group: "lead_to_contact", how: "erased", by: { kind: "staff", email: PRIYA } },
      { group: "kit_request", how: null, by: null },
    ]);
    expect(done.tasks[0]?.person).toEqual({ id: ROHIT, name: "Rohit Malhotra" });
    expect(done.tasks[4]?.reason).toBe("Moved abroad");
    expect(done.tasks[6]).toMatchObject({ person: null, erased: true });
    expect(done.truncated).toBe(false);
    expect(done.staff).toEqual([NEHA, PRIYA]);
  });

  it("gives each what it turned on and when it fell due, as it left: its second line", async () => {
    const done = await doneFor(everyone(), WEEK);
    expect(done.tasks[0]).toMatchObject({
      facts: { group: "lead_to_contact", mobile: "+919810005501" },
      due: "2026-09-19T05:00:00.000Z",
    });
    // Erased by the action that cleared it, and one that left before exits were written: nothing to say.
    const none = done.tasks.filter((each) => each.erased || each.how === null);
    expect(none.map((each) => "facts" in each)).toEqual([false, false]);
  });

  it("leaves out what the warehouse held of a technician's ask, which is no city's", async () => {
    const item = { code: "ADH-1", name: "Adhesive", quantity: 2, unit: "ml", sku: "ADH-30", sku_size: 30, held: 1 };
    const facts = {
      group: "kit_request",
      technician_id: TECHNICIAN,
      technician: "Imran Qureshi",
      reason: null,
      note: null,
      items: [{ ...item, in_warehouse: 40 }],
    } as Task["facts"];
    await left(task("kit_request", "k2", null, facts), { how: "done", by: PRIYA, at: "2026-09-21T03:00:00Z" });
    const done = await doneFor(everyone(), `${WEEK}&group=kit_request&how=done`);
    expect(done.tasks.map((each) => each.facts)).toEqual([{ ...facts, items: [{ ...item, in_warehouse: null }] }]);
  });

  it("narrows to one group, one way out, one person or the system, and one city", async () => {
    const app = everyone();
    const hows = async (query: string) => (await doneFor(app, `${WEEK}&${query}`)).tasks.map((each) => each.how);

    expect(await hows("group=lead_to_contact")).toEqual(["call_logged", "erased"]);
    expect(await hows("how=closed")).toEqual(["closed"]);
    expect(await hows(`by=${NEHA}`)).toEqual(["chat_replied"]);
    expect(await hows("by=system")).toEqual(["lapsed"]);
    // A span says no how, so a way out asked for leaves it out.
    expect(await hows("group=kit_request&how=other")).toEqual([]);
    expect(await hows("group=kit_request")).toEqual([null]);
    // The page's own city, as the board is read in it.
    expect(await hows("city=Delhi")).toEqual(["chat_replied"]);
  });

  it("names the client of a span that carries one, and nobody for an older span or the look's exit for it", async () => {
    const span = (id: string, personId: string | null, closedAt: string | null) =>
      writeRow(
        "task_spans",
        { id, task_group: "recall_call", subject_id: id, episode: "", city: "Gurgaon", person_id: personId },
        { opened_at: "2026-09-16T05:00:00Z", closed_at: closedAt },
      );
    await span("s3", ZOYA, "2026-09-16T06:00:00Z");
    await span("s4", null, null);
    await recordTaskSpans(env.DB, { tasks: [], truncated: false }, { now: NOW, lapseDays: 60, log: createLogger() });

    const done = await doneFor(everyone(), `${WEEK}&group=recall_call`);

    expect(done.tasks.map(({ person, erased, detail, how, by }) => ({ person, erased, detail, how, by }))).toEqual([
      { person: null, erased: false, detail: null, how: "other", by: { kind: "system" } },
      {
        person: { id: ZOYA, name: "Zoya Kapadia" },
        erased: false,
        detail: null,
        how: null,
        by: null,
      },
    ]);
    const before = await doneFor(everyone(), `${WEEK}&group=kit_request`);
    expect(before.tasks[0]).toMatchObject({ person: null, erased: false, detail: null });
  });

  it("keeps an older span with no exit of its own when a later span of the same task has one", async () => {
    const at = { task_group: "recall_call", subject_id: ROHIT, episode: "", city: "Gurgaon", person_id: ROHIT };
    await writeRow("task_spans", at, {
      id: "s3",
      opened_at: "2026-09-16T05:00:00Z",
      closed_at: "2026-09-16T06:00:00Z",
    });
    await writeRow("task_spans", at, {
      id: "s4",
      opened_at: "2026-09-17T05:00:00Z",
      closed_at: "2026-09-17T06:00:00Z",
    });
    await writeRow("task_exits", at, { id: "e4", how: "lapsed", closed_at: "2026-09-17T06:00:00Z" });

    const done = await doneFor(everyone(), `${WEEK}&group=recall_call`);

    expect(done.tasks.map(({ closed_at, how }) => ({ closed_at, how }))).toEqual([
      { closed_at: "2026-09-17T06:00:00Z", how: "lapsed" },
      { closed_at: "2026-09-16T06:00:00Z", how: null },
    ]);
  });

  it("gives the first 200, newest first, and says more left", async () => {
    const many = Array.from({ length: 201 }, (_, at) =>
      task("lead_chat", `m${String(at)}`, { id: ZOYA, name: "Zoya Kapadia" }),
    );
    await exitStatement(env.DB, many, { how: "chat_replied", by: NEHA, at: new Date("2026-09-21T06:00:00Z") }).run();

    const done = await doneFor(everyone(), WEEK);

    expect(done.tasks).toHaveLength(200);
    expect(done.tasks.every((each) => each.closed_at === "2026-09-21T06:00:00.000Z")).toBe(true);
    expect(done.truncated).toBe(true);
  });

  it("refuses a login with no View on Tasks", async () => {
    await enforce();
    await listStaff("new.joiner@maneman.in", []);

    const answer = await request(opsAs(person("new.joiner@maneman.in")), `/api/tasks/done?${WEEK}`);

    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({ error: { code: "not_permitted" } });
  });

  it("keeps a city's login to its own city's tasks", async () => {
    await enforce();
    await listStaff(
      "delhi-lead@maneman.in",
      DEPARTMENTS.map((department) => `${department}:manage:city:Delhi` as const),
    );

    const done = await doneFor(opsAs(person("delhi-lead@maneman.in")), WEEK);

    expect(done.tasks.map((each) => each.person?.name)).toEqual(["Zoya Kapadia"]);
    expect(done.staff).toEqual([NEHA]);
  });

  it("shows a client who moved city where they are now, as the board does, and an erased one where they were", async () => {
    await env.DB.prepare("UPDATE addresses SET pincode = '122018', city = 'Gurgaon' WHERE person_id = ?1")
      .bind(ZOYA)
      .run();
    const inCity = async (city: string) => doneFor(everyone(), `${WEEK}&city=${city}`);

    expect(await inCity("Delhi")).toMatchObject({ tasks: [], staff: [] });
    const gurgaon = await inCity("Gurgaon");
    expect(gurgaon.tasks.map((each) => each.how)).toContain("chat_replied");
    expect(gurgaon.tasks.map((each) => each.erased)).toContain(true);
    expect(gurgaon.staff).toEqual([NEHA, PRIYA]);
  });

  it("keeps a visit's task in the visit's city after its client moves, as the board does", async () => {
    await aVisit({ id: "v-delhi", person_id: ZOYA, service_pincode: "110017", service_city: "Delhi" });
    await left(task("upi_due", "v-delhi", { id: ZOYA, name: "Zoya Kapadia" }), {
      how: "payment_recorded",
      by: PRIYA,
      at: "2026-09-21T03:00:00Z",
    });
    await env.DB.prepare("UPDATE addresses SET pincode = '122018', city = 'Gurgaon' WHERE person_id = ?1")
      .bind(ZOYA)
      .run();
    const inCity = async (city: string) =>
      (await doneFor(everyone(), `${WEEK}&group=upi_due&by=${PRIYA}&city=${city}`)).tasks.map((each) => each.how);

    expect(await inCity("Delhi")).toEqual(["payment_recorded"]);
    expect(await inCity("Gurgaon")).toEqual([]);
  });

  it("shows a technician's task in their city, by the look's exit and its span", async () => {
    await writeRow("kit_requests", { id: "k3", technician_id: TECHNICIAN }, { items: "[]", requested_at: AT });
    const look = { now: NOW, lapseDays: 60, log: createLogger() };
    await recordTaskSpans(env.DB, { tasks: [task("kit_request", "k3", null)], truncated: false }, look);
    await recordTaskSpans(env.DB, { tasks: [], truncated: false }, look);
    const inCity = async (city: string) =>
      (await doneFor(everyone(), `${WEEK}&group=kit_request&how=other&city=${city}`)).tasks.length;

    expect(await inCity("Gurgaon")).toBe(1);
    expect(await inCity("Delhi")).toBe(0);
    const kept =
      "SELECT city FROM task_exits WHERE subject_id = 'k3' UNION ALL SELECT city FROM task_spans WHERE subject_id = 'k3'";
    expect((await env.DB.prepare(kept).all()).results).toEqual([{ city: "Gurgaon" }, { city: "Gurgaon" }]);
  });

  it("calls a client who had given no name by the one given since, with their number now, never kept on the exit", async () => {
    await env.DB.prepare("UPDATE people SET name = '' WHERE id = ?1").bind(ZOYA).run();
    await left(
      task("lead_to_contact", ZOYA, { id: ZOYA, name: "" }, { group: "lead_to_contact", mobile: "+919810005502" }),
      { how: "call_logged", by: NEHA, at: "2026-09-21T03:00:00Z" },
    );
    const zoya = async () => (await doneFor(everyone(), `${WEEK}&group=lead_to_contact&by=${NEHA}`)).tasks[0];

    expect((await zoya())?.person).toEqual({ id: ZOYA, name: "", mobile: "+919810005502" });
    const held = "SELECT COUNT(*) AS n FROM task_exits WHERE facts LIKE '%+91%'";
    expect(await env.DB.prepare(held).first("n")).toBe(0);
    await env.DB.prepare("UPDATE people SET name = 'Zoya Kapadia', mobile_e164 = '+919810005509' WHERE id = ?1")
      .bind(ZOYA)
      .run();
    const named = await zoya();
    expect(named?.person).toEqual({ id: ZOYA, name: "Zoya Kapadia" });
    expect(named?.facts).toEqual({ group: "lead_to_contact", mobile: "+919810005509" });
  });

  it("gives a Supply chain login neither the name nor the number of a client, as its board gives none", async () => {
    const rohit = { id: ROHIT, name: "Rohit Malhotra" };
    await left(task("replacement_order", "r1", rohit), { how: "done", by: PRIYA, at: "2026-09-21T03:00:00Z" });
    await enforce();
    await listStaff("stock@maneman.in", ["supply_chain:view:national"]);

    const done = await doneFor(opsAs(person("stock@maneman.in")), `${WEEK}&group=replacement_order`);

    expect(done.tasks.map((each) => each.person)).toEqual([null]);
    expect(JSON.stringify(done)).not.toMatch(/Rohit|\+91/);
  });

  it("gives what a task about nobody named only where it was written by hand; any other goes by its facts", async () => {
    const chat = { group: "unanswered_chat", mobile: "+919810005521", instagram: null } as Task["facts"];
    const act = { how: "lapsed", by: null, at: "2026-09-21T03:00:00Z" } as const;
    await left({ ...task("unanswered_chat", "c1", null, chat), detail: "+919810005521" }, act);
    await left(task("staff_task_operations", "w1", null), act);
    const nobodys = async (group: string) =>
      (await doneFor(everyone(), `${WEEK}&group=${group}`)).tasks.map(({ detail, facts }) => ({ detail, facts }));

    expect(await nobodys("unanswered_chat")).toEqual([{ detail: null, facts: chat }]);
    expect(await nobodys("staff_task_operations")).toMatchObject([{ detail: "Count the Gurgaon stockroom" }]);
  });

  it("gives what a task written by hand about a client asks for, until they are erased", async () => {
    await writeRow(
      "staff_tasks",
      { id: "w2", department: "operations", what: "Bring the walnut swatches", person_id: ROHIT, city: "Gurgaon" },
      { due_at: AT, created_by: PRIYA, created_at: "2026-09-18T05:00:00Z", done_at: AT, done_by: PRIYA },
    );
    const rohit = { id: ROHIT, name: "Rohit Malhotra" };
    await left(task("staff_task_operations", "w2", rohit), { how: "done", by: PRIYA, at: AT });
    const written = async () => (await doneFor(everyone(), `${WEEK}&group=staff_task_operations`)).tasks;

    expect(await written()).toMatchObject([{ person: rohit, detail: "Bring the walnut swatches" }]);
    await env.DB.batch(personalDataStatements(env.DB, ROHIT, NOW.toISOString()));
    expect(JSON.stringify(await written())).not.toContain("walnut");
  });

  it("gives every group a task left from in those days and places, whatever else is asked", async () => {
    const all = [
      "lead_to_contact",
      "lead_follow_up",
      "lead_chat",
      "address_to_confirm",
      "at_risk_client",
      "kit_request",
      "upi_due",
    ];
    const groups = async (query: string) => (await doneFor(everyone(), `${WEEK}${query}`)).groups;

    expect([...(await groups(""))].sort()).toEqual([...all].sort());
    expect([...(await groups(`&group=upi_due&how=closed&by=${NEHA}`))].sort()).toEqual([...all].sort());
    expect(await groups("&city=Delhi")).toEqual(["lead_chat"]);
  });
});
