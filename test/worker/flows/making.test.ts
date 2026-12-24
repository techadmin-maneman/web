// A flow added, copied and renamed over the console's API (src/domain/flows/making.ts): a draft of its own, from which
// nothing is sent, and whose words are never the first flow's. Everyone is made up. NOW is Monday 21 September 2026, noon
// in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import type { FlowDefinition } from "../../../src/policy/flows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { aboutTheirVisit, added, passAll, standAll } from "../messages/own-message-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

interface Shown {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  readonly version: number | null;
  readonly in_it: number | null;
  readonly mark: string;
  readonly versions: readonly { readonly published_at: string | null; readonly definition: FlowDefinition }[];
  readonly campaign_links: readonly { readonly id: string; readonly name: string }[];
  readonly messages: readonly { readonly template: string; readonly name: string | null; readonly approved: boolean }[];
}
interface Answer {
  readonly flow?: Shown;
  readonly error?: { readonly code: string; readonly fields?: readonly string[] };
}
let ops: App;
const sent = async (path: string, body: object): Promise<Answer & { readonly status: number }> => {
  const answer = await post(ops, path, body);
  return { status: answer.status, ...(await answer.json<Answer>()) };
};
const read = async (id: string) => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Shown }>()).flow;
const count = (table: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");
const messagesOf = ({ steps }: FlowDefinition) => steps.filter((step) => step.kind === "message");
const inForce = async (id: string) => {
  const flow = await read(id);
  const definition = flow.versions.find(({ published_at }) => published_at !== null)?.definition;
  if (definition === undefined) throw new Error(`${id} is not published`);
  return definition;
};
/** What the console calls each message of the code's, by its step. */
const namesFor = (definition: FlowDefinition) =>
  Object.fromEntries(messagesOf(definition).map(({ id }) => [id, `Named ${id}`]));
const CANCELLED = { starts: [{ event: "visit_cancelled", often: "once_a_subject" }], only_for: ["lead"] };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", { ...fakeDependencies(), now: () => NOW }, {}, "ops");
});

describe("a flow added", () => {
  it("is a draft with its end alone, last in the list, on for nobody", async () => {
    const { status, flow } = await sent("/api/flows", { name: "Rebook after a cancel", ...CANCELLED });
    expect(status).toBe(201);
    expect(flow).toMatchObject({ name: "Rebook after a cancel", on: false, version: null, in_it: null });
    expect(flow?.versions).toEqual([
      expect.objectContaining({
        published_at: null,
        definition: { ...CANCELLED, leaves: [], steps: [{ id: "end", kind: "end", outcome: "done" }], falls: [] },
      }),
    ]);
    const { flows } = await (await request(ops, "/api/flows")).json<{ flows: { id: string }[] }>();
    expect(flows.at(-1)?.id).toBe(flow?.id);
  });

  it("is refused a name another has, however it is written, and nothing of it is left", async () => {
    const before = [await count("flows"), await count("flow_versions")];
    const answer = await sent("/api/flows", { name: "after THE demo", ...CANCELLED });
    expect([answer.status, answer.error?.code]).toEqual([409, "name_taken"]);
    expect([await count("flows"), await count("flow_versions")]).toEqual(before);
    expect(await count("audit_log WHERE action = 'flow.add'")).toBe(0);
  });

  it("is one, of two people giving the same name at once", async () => {
    const both = await Promise.all([1, 2].map(() => sent("/api/flows", { name: "Win back", ...CANCELLED })));
    expect(both.map(({ status }) => status).toSorted()).toEqual([201, 409]);
    expect(await count("flow_versions WHERE flow_id IN (SELECT id FROM flows WHERE name = 'Win back')")).toBe(1);
  });

  it("starts from no sign-in code, and is for nobody the engine can't tell", async () => {
    const code = { starts: [{ event: "code_asked", often: "every_time" }], only_for: [] };
    expect((await sent("/api/flows", { name: "Codes", ...code })).error?.fields).toEqual(["code_asked starts no flow"]);
    expect((await sent("/api/flows", { name: "Told", ...CANCELLED, only_for: ["told_of_opening"] })).status).toBe(400);
  });

  it("names the campaign link it is only for", async () => {
    await env.DB.prepare(
      `INSERT INTO campaign_links (id, kind, slug, code, name, utm_source, utm_medium, utm_campaign, city, pincode,
         held_date, created_by, created_at)
       VALUES ('cl-1', 'society', 'lake-view', 'LAKE01', 'Lake View Towers', 'society', 'offline', 'lake-view',
         'Gurgaon', '122002', '2026-08-01', 'growth@maneman.test', '2026-08-01T06:00:00.000Z')`,
    ).run();
    const { flow } = await sent("/api/flows", { name: "Lake View", ...CANCELLED, only_for: [{ came_by: "cl-1" }] });
    expect(flow?.campaign_links).toEqual([{ id: "cl-1", name: "Lake View Towers" }]);
  });
});

describe("a flow copied", () => {
  it.each(["after", "fit", "service", "credits", "next"])(
    "%s has the same steps, with messages of its own",
    async (id) => {
      const source = await inForce(id);
      const { status, flow } = await sent(`/api/flows/${id}/copy`, { name: "Sooner", names: namesFor(source) });
      expect(status).toBe(201);
      expect(flow).toMatchObject({ on: false, version: null });
      const definition = flow?.versions[0]?.definition;
      if (flow === undefined || definition === undefined) throw new Error("no copy");
      const templates = messagesOf(definition).map(({ template }) => template);
      expect(templates.every((template) => template.startsWith("own_"))).toBe(true);
      expect({
        ...definition,
        steps: definition.steps.map((step) => (step.kind === "message" ? { ...step, template: "" } : step)),
      }).toEqual({
        ...source,
        steps: source.steps.map((step) => (step.kind === "message" ? { ...step, template: "" } : step)),
      });
      // A message two steps send is copied once, under the first's name.
      const first = messagesOf(source).filter(
        ({ template }, at, all) => all.findIndex((step) => step.template === template) === at,
      );
      expect(flow.messages.map(({ name }) => name).toSorted()).toEqual(
        first.map((step) => `Named ${step.id} (copy)`).toSorted(),
      );
      expect(await inForce(id)).toEqual(source);
      // What the page saves next is not refused for what the copy came with.
      const kept = await sent(`/api/flows/${flow.id}/draft`, { based_on: flow.mark, definition });
      expect([kept.status, ...(kept.error?.fields ?? [])]).toEqual([200]);
    },
  );

  it("asks a name for each message of the code's, and leaves nothing where one is missing", async () => {
    const before = [await count("flows"), await count("flow_messages")];
    const { status, error } = await sent("/api/flows/after/copy", { name: "Sooner", names: {} });
    expect([status, error?.code]).toEqual([400, "invalid_request"]);
    expect(error?.fields).toEqual(messagesOf(await inForce("after")).map(({ id }) => id));
    expect([await count("flows"), await count("flow_messages")]).toEqual(before);
  });

  it.each(["day", "booking", "payments", "recall"])("%s has a locked step, so no copy is made of it", async (id) => {
    const { status, error } = await sent(`/api/flows/${id}/copy`, { name: "Twice", names: {} });
    expect([status, error?.code]).toEqual([409, "not_changeable"]);
  });

  it("is refused, and nothing written, where the version in force is one only a later release reads", async () => {
    await env.DB.prepare(
      `INSERT INTO flow_versions (flow_id, version, definition, live_at, published_at, engine)
       SELECT flow_id, 99, '{"later":true}', ?1, ?1, 99 FROM flow_versions WHERE flow_id = 'service' LIMIT 1`,
    )
      .bind(NOW.toISOString())
      .run();
    const flows = await count("flows");
    const { status, error } = await sent("/api/flows/service/copy", { name: "Win-back", names: {} });
    expect([status, error?.code]).toEqual([409, "not_changeable"]);
    expect(await count("flows")).toBe(flows);
  });

  it("is one, with one set of messages, of two people giving the same name at once", async () => {
    const source = await inForce("after");
    const copy = () => sent("/api/flows/after/copy", { name: "Sooner", names: namesFor(source) });
    const both = await Promise.all([copy(), copy()]);
    expect(both.map(({ status }) => status).toSorted()).toEqual([201, 409]);
    expect(await count("flow_messages")).toBe(new Set(messagesOf(source).map(({ template }) => template)).size);
  });

  it("has a call's words to approve again, whatever was approved in the first", async () => {
    const call = {
      ...{
        id: "ring",
        kind: "call",
        next: "end",
        if_none: "end",
        tries: 1,
        hours_apart: 1,
        longest: { days: 1 },
        asks: [],
      },
      ...{
        script: { en: "Shall we find you another day?", hi: "क्या हम दूसरा दिन ढूँढें?" },
        hours: { from: 10, to: 18 },
      },
    };
    const first = (await sent("/api/flows", { name: "First", ...CANCELLED })).flow;
    if (first === undefined) throw new Error("no flow");
    const definition = { ...first.versions[0]?.definition, steps: [call, { id: "end", kind: "end", outcome: "done" }] };
    await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = ?2")
      .bind(JSON.stringify(definition), first.id)
      .run();
    const copy = (await sent(`/api/flows/${first.id}/copy`, { name: "Second", names: {} })).flow;
    const { results } = await env.DB.prepare("SELECT step, version, approved_at FROM call_wordings WHERE flow_id = ?1")
      .bind(copy?.id ?? "")
      .all();
    expect(results).toEqual([{ step: "ring", version: 1, approved_at: null }]);
  });
});

describe("the list of flows", () => {
  interface Row {
    readonly id: string;
    readonly made: boolean;
    readonly copyable: boolean;
    readonly first_publish: string | null;
  }
  const rows = async () =>
    new Map((await (await request(ops, "/api/flows")).json<{ flows: Row[] }>()).flows.map((row) => [row.id, row]));

  it("says which may be copied: none with a locked step", async () => {
    const listed = await rows();
    expect(["after", "fit", "service", "day", "booking", "payments"].map((id) => listed.get(id)?.copyable)).toEqual([
      ...[true, true, true],
      ...[false, false, false],
    ]);
    expect([...listed.values()].filter(({ made, first_publish }) => made || first_publish !== null)).toEqual([]);
  });

  it("says what a flow never published waits for, from empty to ready", async () => {
    const made = (await sent("/api/flows", { name: "Rebook after a cancel", ...CANCELLED })).flow;
    if (made === undefined) throw new Error("no flow");
    const waitsFor = async () => (await rows()).get(made.id)?.first_publish;
    expect((await rows()).get(made.id)).toMatchObject({ made: true, copyable: true, first_publish: "empty" });

    const message = await added(aboutTheirVisit());
    const write = (steps: readonly object[]) =>
      env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = ?2")
        .bind(JSON.stringify({ ...CANCELLED, leaves: [], steps, falls: [] }), made.id)
        .run();
    const sends = { id: "ask", kind: "message", template: message, goes: "any_time", late: "any", next: "end" };
    const end = { id: "end", kind: "end", outcome: "done" };
    await write([sends, end, { id: "lost", kind: "end", outcome: "done" }]);
    expect(await waitsFor()).toBe("steps");
    await write([sends, end]);
    expect(await waitsFor()).toBe("words");
    await standAll(message, "with_whatsapp");
    expect(await waitsFor()).toBe("whatsapp");
    await standAll(message, "refused");
    expect(await waitsFor()).toBe("words");
    await passAll(message);
    // WhatsApp knows a version by the name it is given as it is approved.
    await env.DB.prepare(
      "UPDATE message_wordings SET approved_at = ?2, approved_by = 'x', name = 'day_before_1' WHERE message = ?1",
    )
      .bind(message, NOW.toISOString())
      .run();
    expect(await waitsFor()).toBe("ready");
  });
});

it.each([
  ["added", "/api/flows", { name: "Win-back", ...CANCELLED }, 201],
  ["copied", "/api/flows/service/copy", { name: "Win-back", names: {} }, 400],
  ["renamed", "/api/flows/service/rename", { was: "Nobody's name for it", name: "Win-back" }, 409],
])("a flow is %s by Growth alone, at Manage", async (_, path, body, answered) => {
  await enforce();
  await listStaff("asha@maneman.test", ["growth:manage:national"]);
  await listStaff("ravi@maneman.test", ["growth:view:national"]);
  await listStaff("neha@maneman.test", ["clients_care:manage:national"]);
  const asked = async (who: string) => (await post(opsAs(person(`${who}@maneman.test`)), path, body)).status;
  expect([await asked("ravi"), await asked("neha")]).toEqual([403, 403]);
  // Past the door, it is what was sent that is judged.
  expect(await asked("asha")).toBe(answered);
});

describe("a flow renamed", () => {
  const rename = async (id: string, was: string, name: string) => {
    const { status, error, flow } = await sent(`/api/flows/${id}/rename`, { was, name });
    return [status, error?.code ?? flow?.name];
  };

  it("takes a new name, or its own in other letters", async () => {
    expect(await rename("after", "After the demo", "Demo to fit")).toEqual([200, "Demo to fit"]);
    expect(await rename("after", "Demo to fit", "Demo to Fit")).toEqual([200, "Demo to Fit"]);
    expect(await count("audit_log WHERE action = 'flow.rename'")).toBe(2);
  });

  it("is kept as it reads, and is another's where the two read alike", async () => {
    expect(await rename("after", "After the demo", " Été\n in\u200B  Delhi ")).toEqual([200, "Été in Delhi"]);
    for (const alike of ["ÉTÉ IN DELHI", "E\u0301te\u0301 in Delhi", "Été in\u200D Delhi", "Été\u00A0in Delhi"]) {
      expect(await rename("service", "After the second service", alike), alike).toEqual([409, "name_taken"]);
      expect((await sent("/api/flows", { name: alike, ...CANCELLED })).status, alike).toBe(409);
    }
    expect(await rename("service", "After the second service", "\u200B\n")).toEqual([400, "invalid_request"]);
  });

  it("is refused another's name, one read before someone else's, and any for a locked flow", async () => {
    expect(await rename("after", "After the demo", "recall")).toEqual([409, "name_taken"]);
    expect(await rename("after", "An older name", "Demo to fit")).toEqual([409, "superseded"]);
    expect(await rename("payments", "Payments and refunds", "Money")).toEqual([409, "not_changeable"]);
    expect(await rename("none", "None", "Money")).toEqual([404, "not_found"]);
    expect(await count("audit_log WHERE action = 'flow.rename'")).toBe(0);
  });
});
