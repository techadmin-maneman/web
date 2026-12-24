// A flow's draft, kept, discarded and published (src/domain/flows/drafts.ts, src/routes/ops/flows.ts;
// docs/decisions/0436-flows-as-data.md): nothing is sent from a draft, no change is lost to another's, and the server
// refuses what is locked and what a check stops.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { discardDraft, publishDraft, saveDraft } from "../../../src/domain/flows/drafts.ts";
import { flowInFull } from "../../../src/domain/flows/flows.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import type { PublishFault } from "../../../src/policy/flow-checks.ts";
import type { FlowChange } from "../../../src/policy/flow-diff.ts";
import type { FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { added } from "../messages/own-message-fixtures.ts";
import { words } from "../messages/wording-fixtures.ts";
import { post } from "../ops/staff-fixtures.ts";
import { changedDuring } from "./timed-pass.ts";

interface Flow {
  version: number | null;
  versions: { version: number; published_at: string | null; published_by: string | null; definition: FlowDefinition }[];
  mark: string;
  draft_state: {
    changes: FlowChange[];
    faults: PublishFault[];
    edited_by: string | null;
    edited_at: string | null;
  } | null;
}

let ops: App;

const read = async (id = "after") => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Flow }>()).flow;
const write = (what: "draft" | "discard" | "publish", mark: string, definition?: unknown, id = "after") =>
  post(ops, `/api/flows/${id}/${what}`, { based_on: mark, ...(definition === undefined ? {} : { definition }) });
const refusal = async (answer: Response) => {
  const { error } = await answer.json<{ error: { code: string; fields?: string[] } }>();
  return [answer.status, error.code, ...(error.fields ?? [])];
};

/** The version in force, or the draft. */
const definitionOf = (flow: Flow, draft = false): FlowDefinition => {
  const found = flow.versions.find(({ published_at }) => (published_at === null) === draft);
  if (found === undefined) throw new Error("no such version");
  return found.definition;
};
const withStep = (definition: FlowDefinition, id: string, change: (step: FlowStep) => FlowStep): FlowDefinition => ({
  ...definition,
  steps: definition.steps.map((step) => (step.id === id ? change(step) : step)),
});
const waits = (definition: FlowDefinition, id: string, days: number) =>
  withStep(definition, id, (step) =>
    step.kind === "wait" ? { ...step, until: { after: "visit", by: { days } } } : step,
  );
const off = (definition: FlowDefinition, id: string) =>
  withStep(definition, id, (step) => (step.kind === "message" ? { ...step, off: true } : step));
const rows = (id = "after") =>
  env.DB.prepare(
    "SELECT version, definition, live_at, published_by FROM flow_versions WHERE flow_id = ?1 ORDER BY version",
  )
    .bind(id)
    .all<{ version: number; definition: string; live_at: string | null; published_by: string | null }>()
    .then(({ results }) => results);
const logged = () =>
  env.DB.prepare("SELECT action, detail FROM audit_log WHERE subject_kind = 'flow' ORDER BY rowid")
    .all<{ action: string; detail: string }>()
    .then(({ results }) => results.map(({ action, detail }) => [action, JSON.parse(detail) as unknown] as const));

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("a draft", () => {
  it("is kept beside the version in force, which it leaves as it is, with its changes counted", async () => {
    const flow = await read();
    const before = await rows();
    expect((await write("draft", flow.mark, off(waits(definitionOf(flow), "two_days", 3), "last_nudge"))).status).toBe(
      200,
    );
    const now = await read();
    expect(now.version).toBe(flow.version);
    expect(now.draft_state).toMatchObject({
      changes: [
        { change: "until", step: "two_days" },
        { change: "off", step: "last_nudge" },
      ],
      faults: [],
      edited_at: NOW.toISOString(),
    });
    expect((await rows()).slice(0, before.length)).toEqual(before);
    expect(await logged()).toEqual([["flow.draft", { version: 3, changes: 2 }]]);
    const { flows } = await (
      await request(ops, "/api/flows")
    ).json<{
      flows: { id: string; draft_changes: number | null }[];
    }>();
    expect(flows.filter(({ draft_changes }) => draft_changes !== null)).toMatchObject([
      { id: "after", draft_changes: 2 },
    ]);
  });

  it("is gone once it says what the version in force says, or is discarded", async () => {
    const flow = await read();
    const live = definitionOf(flow);
    await write("draft", flow.mark, waits(live, "two_days", 3));
    expect((await write("draft", (await read()).mark, live)).status).toBe(200);
    expect((await read()).draft_state).toBeNull();
    await write("draft", flow.mark, waits(live, "two_days", 4));
    expect((await write("discard", (await read()).mark)).status).toBe(200);
    expect((await read()).draft_state).toBeNull();
    expect(await rows()).toHaveLength(2);
  });

  it("takes one of two edits made from the same text, at once or one after the other, and says so to the other", async () => {
    const flow = await read();
    const edits = [3, 4].map((days) => write("draft", flow.mark, waits(definitionOf(flow), "two_days", days)));
    expect((await Promise.all(edits)).map(({ status }) => status).toSorted()).toEqual([200, 409]);
    const { mark } = await read();
    const more = [5, 6].map((days) => write("draft", mark, waits(definitionOf(flow), "two_days", days)));
    expect((await Promise.all(more)).map(({ status }) => status).toSorted()).toEqual([200, 409]);
    expect(await refusal(await write("discard", mark))).toEqual([409, "superseded"]);
    expect(await refusal(await write("publish", mark))).toEqual([409, "superseded"]);
    expect((await logged()).map(([action]) => action)).toEqual(["flow.draft", "flow.draft"]);
  });

  it("may not change what is locked, nor go round for ever, and leaves no draft", async () => {
    const own = await read("own");
    expect((await write("draft", own.mark, off(definitionOf(own), "welcome"), "own")).status).toBe(200);
    const day = await read("day");
    expect(await refusal(await write("draft", day.mark, off(definitionOf(day), "arrived"), "day"))).toEqual([
      400,
      "invalid_request",
      "arrived is locked and changed",
    ]);
    const after = await read();
    const round = withStep(definitionOf(after), "nudge", (step) => ({ ...step, next: "two_days" }) as FlowStep);
    expect((await refusal(await write("draft", after.mark, round))).slice(0, 2)).toEqual([400, "invalid_request"]);
    expect((await read("day")).draft_state).toBeNull();
    expect((await read()).draft_state).toBeNull();
  });

  it("may not ask what nothing in its flow can tell", async () => {
    const flow = await read();
    const asking = (fact: "booked_since" | "fit_booked") =>
      withStep(definitionOf(flow), "still_going_ahead", (step) =>
        step.kind === "branch"
          ? { ...step, paths: [...step.paths, { when: [{ not: fact }], next: step.otherwise }] }
          : step,
      );
    expect(await refusal(await write("draft", flow.mark, asking("booked_since")))).toEqual([
      400,
      "invalid_request",
      "booked_since is not known in this flow",
    ]);
    expect((await write("draft", flow.mark, asking("fit_booked"))).status).toBe(200);
  });

  it("may not be made of a flow no one may change, nor of none", async () => {
    const payments = await read("payments");
    expect(await refusal(await write("draft", payments.mark, definitionOf(payments), "payments"))).toEqual([
      409,
      "not_changeable",
    ]);
    expect((await write("discard", payments.mark, undefined, "nothing")).status).toBe(404);
  });
});

describe("who changed a draft", () => {
  it("is whoever did last, whatever else was done to the flow since", async () => {
    const by = (name: string, hours: number) => ({
      id: "after",
      actor: { kind: "staff", id: `${name}@example.com` } as const,
      now: new Date(NOW.getTime() + hours * 3_600_000),
      requestId: "test",
    });
    for (const [name, hours] of [
      ["asha", 1],
      ["neha", 2],
    ] as const) {
      const flow = await read();
      const definition = waits(definitionOf(flow), "two_days", 2 + hours);
      await saveDraft(env.DB, { ...by(name, hours), based_on: flow.mark, definition });
    }
    await switchFlow(env.DB, { ...by("ravi", 3), on: false, stop_them: false, others: {} }, createLogger());
    const flow = await flowInFull(env.DB, "after", { now: NOW, log: createLogger() });
    expect(flow?.draft_state).toMatchObject({
      edited_by: "neha@example.com",
      edited_at: by("neha", 2).now.toISOString(),
    });
  });
});

describe("publishing", () => {
  it("puts the draft in force, by whoever published it", async () => {
    const flow = await read();
    const edit = waits(definitionOf(flow), "two_days", 3);
    await write("draft", flow.mark, edit);
    expect((await write("publish", (await read()).mark)).status).toBe(200);
    const now = await read();
    expect(now).toMatchObject({ version: 3, draft_state: null });
    expect(definitionOf(now)).toEqual(edit);
    expect((await rows())[2]?.live_at).toBe(NOW.toISOString());
    expect((await rows())[2]?.published_by).not.toBeNull();
    expect((await logged()).at(-1)).toEqual(["flow.publish", { version: 3, changes: 1 }]);
  });

  it("lands once of two at once", async () => {
    const flow = await read();
    await write("draft", flow.mark, waits(definitionOf(flow), "two_days", 3));
    const { mark } = await read();
    const both = await Promise.all([write("publish", mark), write("publish", mark)]);
    expect(both.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    expect((await logged()).filter(([action]) => action === "flow.publish")).toHaveLength(1);
  });

  it("is refused by each check, and leaves the draft", async () => {
    const live = definitionOf(await read());
    const refused = async (definition: FlowDefinition, checks: string[]) => {
      expect((await write("draft", (await read()).mark, definition)).status).toBe(200);
      expect(await refusal(await write("publish", (await read()).mark))).toEqual([409, "not_ready", ...checks]);
      expect((await read()).version).toBe(2);
    };
    await refused(waits(live, "two_days", 9), ["waits"]);
    await refused(
      withStep(live, "follow_up", (step) => ({ ...step, next: "gone" }) as FlowStep),
      ["nowhere"],
    );
    await refused(
      withStep(live, "follow_up", (step) => ({ ...step, next: "nudge" }) as FlowStep),
      ["launches"],
    );
    await env.DB.prepare(
      `UPDATE message_template_texts SET status = 'awaiting' WHERE language = 'en' AND name IN
         (SELECT name FROM message_template_versions WHERE message = 'consultation_follow_up_v3')`,
    ).run();
    await refused(waits(live, "two_days", 3), ["approved"]);
  });
});

describe("a draft whose messages' words hold it", () => {
  const publish = async (id: string) => refusal(await write("publish", (await read(id)).mark, undefined, id));
  const faults = async (id: string) => (await read(id)).draft_state?.faults;
  const status = (language: string, to: string) =>
    env.DB.prepare("UPDATE message_wording_texts SET status = ?2 WHERE language = ?1").bind(language, to).run();

  it("waits for WhatsApp to pass new words in both languages", async () => {
    await words({ message: "consultation_follow_up_v3", en: "passed", hi: "with_whatsapp" });
    const flow = await read();
    expect((await write("draft", flow.mark, waits(definitionOf(flow), "two_days", 3))).status).toBe(200);
    expect(await publish("after")).toEqual([409, "not_ready", "new_words"]);
    expect(await faults("after")).toEqual([{ check: "new_words", step: "follow_up", standing: "with_whatsapp" }]);
    await status("hi", "passed");
    expect((await write("publish", (await read()).mark)).status).toBe(200);
  });

  it("is refused where a wait makes them untrue, until they name no day", async () => {
    const flow = await read("day");
    const sooner = withStep(definitionOf(flow), "evening_before", (step) =>
      step.kind === "wait" ? { ...step, until: { before: "visit", by: { days: 3 } } } : step,
    );
    expect((await write("draft", flow.mark, sooner, "day")).status).toBe(200);
    expect(await publish("day")).toEqual([409, "not_ready", "untrue"]);
    expect(await faults("day")).toContainEqual({
      check: "untrue",
      step: "reminder",
      word: "tomorrow",
      wait: "evening_before",
    });
    for (const message of ["visit_reminder_v1", "visit_reminder_questions_v1", "own_patch_reminder_v1"] as const)
      await words({ message, buttons: '[{"kind":"stop","label":"Stop messages"}]' });
    expect(await faults("day")).toEqual([]);
    expect((await write("publish", (await read("day")).mark, undefined, "day")).status).toBe(200);
  });
});

it("is not published with a message ops wrote whose words no one has approved, though the one in force has it", async () => {
  await write("draft", (await read()).mark, waits(definitionOf(await read()), "two_days", 3));
  const own = `own_${"0a".repeat(12)}`;
  await env.DB.prepare(
    "UPDATE flow_versions SET definition = json_replace(definition, (SELECT fullkey || '.template' FROM json_each(definition, '$.steps') WHERE value ->> '$.id' = 'nudge'), ?1) WHERE flow_id = 'after' AND version >= 2",
  )
    .bind(own)
    .run();
  const { mark, draft_state } = await read();
  const faults = [{ check: "words", step: "nudge", problem: expect.stringMatching(/^nudge /) as string }];
  expect(draft_state).toMatchObject({ faults });
  const by = { id: "after", actor: { kind: "staff", id: "ops@example.com" }, now: NOW, requestId: "test" } as const;
  const publish = { ...by, based_on: mark, others: {} };
  expect(await publishDraft(env.DB, publish, createLogger())).toEqual({ kind: "faults", faults });
});

it("tells once of a step whose own words are new and may not go out yet, by where the new ones stand", async () => {
  const own = await added();
  await write("draft", (await read()).mark, waits(definitionOf(await read()), "two_days", 3));
  await env.DB.prepare(
    "UPDATE flow_versions SET definition = json_replace(definition, (SELECT fullkey || '.template' FROM json_each(definition, '$.steps') WHERE value ->> '$.id' = 'nudge'), ?1) WHERE flow_id = 'after' AND version >= 2",
  )
    .bind(own)
    .run();
  expect((await read()).draft_state?.faults).toEqual([{ check: "new_words", step: "nudge", standing: "draft" }]);
});

describe("a write another came before, between its reads and its own", () => {
  const edit = { id: "after", actor: { kind: "staff", id: "ops@example.com" }, now: NOW, requestId: "test" } as const;
  const text = (days: number, flow: FlowDefinition) => JSON.stringify(waits(flow, "two_days", days));
  const FIRST = {
    published:
      "UPDATE flow_versions SET live_at = ?1, published_at = ?1, published_by = ?2 WHERE live_at IS NULL AND ?3 <> ''",
    edited: "UPDATE flow_versions SET definition = ?3 WHERE live_at IS NULL AND flow_id = 'after' AND ?1 <> ?2",
    released: `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
               SELECT 'after', 99, ?1, 1, ?3 WHERE ?2 <> ''`,
  };

  it.each([
    ["kept", "published"],
    ["kept", "edited"],
    ["discarded", "published"],
    ["discarded", "edited"],
    ["published", "published"],
    ["published", "edited"],
    ["published", "released"],
  ] as const)("is not %s where the draft was %s first, which stands", async (what, first) => {
    const flow = await read();
    const live = definitionOf(flow);
    await write("draft", flow.mark, waits(live, "two_days", 3));
    let left: unknown;
    const db = changedDuring(async () => {
      if (left !== undefined) return;
      await env.DB.prepare(FIRST[first]).bind(NOW.toISOString(), "asha@example.com", text(4, live)).run();
      left = await rows();
    });
    const mine = { ...edit, based_on: (await read()).mark };
    const wrote = {
      kept: () => saveDraft(db, { ...mine, definition: waits(live, "two_days", 5) }),
      discarded: () => discardDraft(db, mine),
      published: () => publishDraft(db, { ...mine, others: {} }, createLogger()),
    };
    expect(await wrote[what]()).toEqual({ kind: "moved" });
    expect(await rows()).toEqual(left);
    expect((await logged()).map(([action]) => action)).toEqual(["flow.draft"]);
  });

  it("is in force once published, though a release brought a later version while it was a draft", async () => {
    const flow = await read();
    const live = definitionOf(flow);
    await write("draft", flow.mark, waits(live, "two_days", 3));
    await env.DB.prepare(FIRST.released).bind(NOW.toISOString(), "asha@example.com", text(4, live)).run();
    expect(await publishDraft(env.DB, { ...edit, based_on: (await read()).mark, others: {} }, createLogger())).toEqual({
      kind: "done",
    });
    const now = await read();
    expect(now.version).toBe(100);
    expect(definitionOf(now)).toEqual(waits(live, "two_days", 3));
  });
});
