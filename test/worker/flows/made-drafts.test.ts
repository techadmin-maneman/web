// A flow ops made, edited, published and switched over the console's API (src/routes/ops/flows.ts): what starts it and whom
// it is for are theirs to change, and one that shares a start with another is chosen for. Everyone is made up. NOW is
// Monday 21 September 2026, half past two in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { ENGINE, type FlowDefinition } from "../../../src/policy/flows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";

let ops: App;
let now = NOW;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const flows = () => rows("SELECT id, is_on FROM flows WHERE made_at IS NOT NULL ORDER BY id");

const DAY = { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "end" } as const;
const END = { id: "end", kind: "end", outcome: "done" } as const;
const defined = (event: string, more: object = {}) => ({
  ...{ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], steps: [DAY, END], falls: [] },
  ...more,
});

/** A flow ops made, as it is before its first publish. */
async function made(id: string, definition: object = defined("number_left")): Promise<void> {
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES (?1, ?1, 90, 0, 0, '{}', ?2)`,
    id,
    later(-600).toISOString(),
  );
  await run(
    "INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, 1, ?2)",
    id,
    JSON.stringify(definition),
  );
}

interface Shown {
  readonly on: boolean;
  readonly version: number | null;
  readonly mark: string;
  readonly versions: readonly { readonly definition: FlowDefinition }[];
}
const read = async (id: string) => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Shown }>()).flow;
const answered = async (answer: Response): Promise<unknown[]> => {
  const { error } = await answer.json<{ error?: { code: string; fields?: string[] } }>();
  return error === undefined ? [answer.status] : [answer.status, error.code, ...(error.fields ?? [])];
};
const write = async (id: string, what: "draft" | "discard" | "publish", more: object = {}) =>
  answered(await post(ops, `/api/flows/${id}/${what}`, { based_on: (await read(id)).mark, ...more }));

beforeEach(async () => {
  captureLogs();
  now = NOW;
  await markDatabase();
  ops = appFor("local", { ...fakeDependencies(), now: () => now }, {}, "ops");
});

describe("the draft of a flow never published", () => {
  it("takes another start and whom it is for, and is put in force with them", async () => {
    await made("one");
    const definition = defined("no_show_ruled", { only_for: ["fitted", "a_service", { came_by: "summer" }] });
    expect(await write("one", "draft", { definition })).toEqual([200]);
    expect(await read("one")).toMatchObject({ on: false, version: null, versions: [{ definition }] });
    expect(await write("one", "publish")).toEqual([200]);
    expect(await read("one")).toMatchObject({ on: true, version: 1 });
    expect(await rows("SELECT engine, live_at, published_by FROM flow_versions WHERE flow_id = 'one'")).toEqual([
      { engine: ENGINE, live_at: NOW.toISOString(), published_by: expect.any(String) as string },
    ]);
    expect(
      await rows(
        "SELECT action, detail FROM audit_log WHERE subject_kind = 'flow' AND subject_id = 'one' ORDER BY rowid",
      ),
    ).toEqual([
      { action: "flow.draft", detail: '{"version":1}' },
      { action: "flow.publish", detail: '{"version":1}' },
    ]);
  });

  it("is not taken back, as there is nothing under it", async () => {
    await made("one");
    expect(await write("one", "discard")).toEqual([409, "not_changeable"]);
    expect((await read("one")).versions).toHaveLength(1);
  });

  const asks = (condition: object) => ({
    steps: [{ id: "asks", kind: "branch", paths: [{ when: [condition], next: "end" }], otherwise: "day" }, DAY, END],
  });
  it.each([
    ["starts from a sign-in code", defined("code_asked"), "code_asked starts no flow"],
    ["is for what nothing tells of", defined("number_left", { only_for: ["credits_used"] }), "credits_used"],
    ["ends by what nothing tells of", defined("number_left", { leaves: ["credits_used"] }), "credits_used"],
    ["asks what nothing tells of", defined("number_left", asks({ fact: "service_overdue" })), "service_overdue"],
    [
      "watches for what nothing tells of",
      defined("number_left", { falls: [{ id: "used", happens: "credits_used", next: "end" }] }),
      "credits_used",
    ],
    [
      "goes round for ever",
      defined("number_left", { steps: [{ ...DAY, next: "day" }, END] }),
      "day leads back to itself",
    ],
    [
      "waits into the night",
      defined("number_left", { steps: [{ ...DAY, until: { ...DAY.until, at: "22:30" } }, END] }),
      "day ends outside 09:00 to 21:00",
    ],
  ])("is refused where it %s", async (_, definition, why) => {
    await made("one");
    const [status, code, ...fields] = await write("one", "draft", { definition });
    expect([status, code]).toEqual([400, "invalid_request"]);
    expect(fields).toContainEqual(expect.stringContaining(why));
    expect((await read("one")).versions).toMatchObject([{ definition: defined("number_left") }]);
  });

  it("may ask and watch for what is told of everyone in a flow ops made", async () => {
    await made("one");
    const falls = [{ id: "booked", happens: "next_visit_booked", next: "end" }];
    const definition = defined("number_left", { ...asks({ not: "questions_left" }), falls, leaves: ["person_lost"] });
    expect(await write("one", "draft", { definition })).toEqual([200]);
  });
});

it("refuses a wait into the night in a flow a release brought too", async () => {
  const { versions } = await read("after");
  const was = versions[0]?.definition ?? expect.fail();
  const steps = was.steps.map((step) =>
    step.id === "two_days" && step.kind === "wait" ? { ...step, until: { ...step.until, at: "06:00" } } : step,
  );
  expect(await write("after", "draft", { definition: { ...was, steps } })).toEqual([
    400,
    "invalid_request",
    "two_days ends outside 09:00 to 21:00",
  ]);
});

describe("a flow ops made, once it is in force", () => {
  it("has a start changed alone kept as a draft, asked of the flow that has it, and put in force", async () => {
    await made("one");
    await made("two", defined("no_show_ruled"));
    expect([await write("one", "publish"), await write("two", "publish")]).toEqual([[200], [200]]);
    const starts = ["no_show_ruled", "number_left"].map((event) => ({ event, often: "every_time" }));
    expect(await write("two", "draft", { definition: defined("no_show_ruled", { starts }) })).toEqual([200]);
    expect((await read("two")).versions).toHaveLength(2);
    expect(await write("two", "publish")).toEqual([409, "shares_start", "one"]);
    now = later(5);
    expect(await write("two", "publish", { others: { one: "off" } })).toEqual([200]);
    expect(await read("two")).toMatchObject({ on: true, version: 2 });
    expect(await flows()).toEqual([
      { id: "one", is_on: 0 },
      { id: "two", is_on: 1 },
    ]);
  });
});
