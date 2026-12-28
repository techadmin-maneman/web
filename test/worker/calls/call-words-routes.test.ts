// A call's words and its test over the console's routes (src/routes/ops/call-words.ts, call-words.tests.ts), with the provider
// faked: what each move answers, what is refused, and that a test leaves nothing but its line in the log. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import type { CallingProvider, CallNow } from "../../../src/providers/calling/index.ts";
import { NOW } from "../basics.ts";
import { opsPublish } from "../flows/edits.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { beatenBy } from "../messages/own-message-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { approve as approveKind } from "./made-up-agents.ts";

const PATH = "/api/flows/after/calls/ring";
const NEHA = "neha.kapoor@maneman.test";
const HI = "नमस्ते {{1}}, क्या अभी बात हो सकती है?";
const saying = (en: string, hi = HI) => ({
  script: { en, hi },
  call_kind: "demo_booking",
  asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" as const }],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
});
const ONE = saying("Hello {{1}}, is now a good time?");
const TWO = saying("Hello {{1}}, a word?");

let placedAs: string;
let reference: string | null;
let now: CallNow | null;
const provider: CallingProvider = {
  name: "bolna",
  kindsReady: () => Promise.resolve(null),
  hearsStop: () => Promise.resolve({ state: "yes" }),
  place: (call) => {
    reference = call.reference;
    return Promise.resolve({ state: "placed", id: placedAs, kindVersion: null });
  },
  placeTry: () => Promise.reject(new Error("no try is rung here")),
  find: () => Promise.resolve([]),
  heard: () => Promise.resolve({ calls: [], unread: 0, hasMore: false }),
  stop: () => Promise.resolve(false),
  read: () =>
    Promise.resolve(
      now ?? {
        state: "ended",
        reference,
        result: "done",
        seconds: 61,
        transcript: [{ who: "person", said: "Yes." }],
        note: "Wants a demo.",
        answers: { wants: true },
        scored: { lines: {}, broken: [] },
      },
    ),
  newsOf: () => null,
};

const CALLING = { apiKey: "made-up", fromNumber: null, webhookToken: null };
let ops: App;
const opsWith = (calling: CallingProvider | null, allowlist: string[] = []): App =>
  appFor("local", fakeDependencies({ calling }), { calling: { ...CALLING, allowlist } }, "ops");

interface Told {
  readonly going: { words: { script: { en: string } }; revision: string } | null;
  readonly new: { words: { script: { en: string } }; revision: string } | null;
  readonly standing: string | null;
  readonly history: readonly unknown[];
  readonly revision: string;
  readonly calls_on: boolean;
}
const send = (method: string, path: string, body: object) =>
  request(ops, `${PATH}${path}`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const callOf = async (response: Response): Promise<Told> => {
  expect(response.status).toBe(200);
  return (await response.json<{ call: Told }>()).call;
};
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [response.status, error.code, ...(error.fields ?? [])];
};
const read = async () => callOf(await request(ops, `${PATH}/words`));
const write = async (words: object) => send("PATCH", "/words", { words, revision: (await read()).revision });
const move = async (what: string) => send("POST", `/words/${what}`, { revision: (await read()).revision });
const goBack = async (going?: string) => {
  const stands = await read();
  return send("POST", "/words/go-back", {
    revision: stands.revision,
    going_revision: going ?? stands.going?.revision ?? "",
  });
};
const shown = ({ going, new: next, standing, history }: Told) => [
  going?.words.script.en ?? null,
  next?.words.script.en ?? null,
  standing,
  history.length,
];
const test = async (changes: object = {}) => {
  const { going, new: next } = await read();
  return send("POST", "/test", { to: NEHA, language: "en", revision: (next ?? going)?.revision, ...changes });
};

beforeEach(async () => {
  await markDatabase();
  await approveKind("demo_booking", { finds: ONE.asks });
  now = null;
  placedAs = "call-1";
  reference = null;
  ops = opsWith(provider);
  await env.DB.prepare(
    "INSERT INTO staff (email, active, added_by, added_at, mobile_e164) VALUES (?1, 1, 'owner', ?2, '+919810004417')",
  )
    .bind(NEHA, NOW.toISOString())
    .run();
  await callOf(await write(ONE));
  await callOf(await move("approve"));
  const row = await env.DB.prepare(
    "SELECT version, definition FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
  ).first<{ version: number; definition: string }>();
  const flow = FlowDefinition.parse(JSON.parse(row?.definition ?? ""));
  const first = flow.steps[0]?.id ?? "";
  const ring: FlowStep = { id: "ring", kind: "call", ...ONE, hours: { from: 10, to: 19 }, if_none: first, next: first };
  await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'after' AND version = ?2")
    .bind(JSON.stringify({ ...flow, steps: [ring, ...flow.steps] }), row?.version ?? 0)
    .run();
});

describe("a call's words over the routes", () => {
  it("are told at each step: written, approved, published, gone back from and given up", async () => {
    const [one, two] = [ONE.script.en, TWO.script.en];
    expect(shown(await read())).toEqual([one, null, null, 1]);
    expect(shown(await callOf(await write(TWO)))).toEqual([one, two, "draft", 1]);
    expect(shown(await callOf(await move("approve")))).toEqual([one, two, "approved", 1]);
    await opsPublish("after", (flow) => flow);
    expect(shown(await read())).toEqual([two, null, null, 2]);
    expect(shown(await callOf(await goBack()))).toEqual([two, one, "approved", 2]);
    expect(shown(await callOf(await move("give-up")))).toEqual([two, null, null, 2]);
  });

  it("are refused with no Hindi, with a price, once others stand, and with nothing to approve", async () => {
    expect(await errorOf(await write(saying("Hello {{1}}, it is ₹500.")))).toEqual([
      400,
      "invalid_request",
      "en.price",
    ]);
    expect(await errorOf(await move("approve"))).toEqual([409, "superseded"]);
    expect(await errorOf(await goBack(crypto.randomUUID()))).toEqual([409, "superseded"]);
    await callOf(await write(saying(TWO.script.en, "")));
    expect(await errorOf(await move("approve"))).toEqual([400, "invalid_request", "hi"]);
    const { revision } = await read();
    await callOf(await write(TWO));
    expect(await errorOf(await send("POST", "/words/approve", { revision }))).toEqual([409, "superseded"]);
  });

  it("are refused as held, and not as asked after, where a locked step after the call would move", async () => {
    const row = await env.DB.prepare(
      "SELECT definition ->> '$.steps[1].id' AS id FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
    ).first<{ id: string }>();
    await env.DB.prepare("UPDATE flows SET step_locks = ?1 WHERE id = 'after'")
      .bind(JSON.stringify({ [row?.id ?? ""]: "place" }))
      .run();
    await callOf(await write({ ...TWO, tries: 2 }));
    expect(await errorOf(await move("approve"))).toEqual([400, "invalid_request", "held"]);
  });

  it("are not found where their flow is deleted as they are saved", async () => {
    const { revision } = await read();
    const DB = beatenBy(() =>
      env.DB.batch(
        ["call_wordings WHERE flow_id", "flow_versions WHERE flow_id", "flows WHERE id"].map((of) =>
          env.DB.prepare(`DELETE FROM ${of} = 'after'`),
        ),
      ),
    );
    const body = JSON.stringify({ words: TWO, revision });
    const headers = { Origin: "https://maneman.test", "Content-Type": "application/json" };
    const answer = await request(ops, `${PATH}/words`, { method: "PATCH", headers, body }, { DB });
    expect(await errorOf(answer)).toEqual([404, "not_found"]);
  });

  it("are read by whoever may see Growth or runs Care, and changed or rung by neither", async () => {
    await listStaff("growth.view@maneman.test", ["growth:view:national"]);
    await listStaff("care.lead@maneman.test", ["clients_care:manage:national"]);
    await enforce();
    const { revision } = await read().catch(() => ({ revision: crypto.randomUUID() }));
    for (const email of ["growth.view@maneman.test", "care.lead@maneman.test"]) {
      ops = opsAs(person(email));
      expect((await request(ops, `${PATH}/words`)).status).toBe(200);
      const refused = [
        await send("PATCH", "/words", { words: TWO, revision }),
        await send("POST", "/words/approve", { revision }),
        await send("POST", "/words/give-up", { revision }),
        await send("POST", "/words/go-back", { revision, going_revision: revision }),
        await send("POST", "/test", { to: NEHA, language: "en", revision }),
        await request(ops, `${PATH}/test/call-1`),
      ];
      expect(refused.map(({ status }) => status)).toEqual(refused.map(() => 403));
    }
    expect(reference).toBeNull();
  });
});

describe("a test of a call over the routes", () => {
  const readTest = (call = "call-1", path = PATH) => request(ops, `${path}/test/${call}`);

  it("rings one of the team and is read back, with its line in the log and no number in it", async () => {
    const placed = await test();
    expect([placed.status, await placed.json()]).toEqual([200, { state: "calling", call: "call-1" }]);
    now = { state: "under_way" };
    expect(await (await readTest()).json()).toEqual({ state: "calling" });
    now = null;
    expect(await (await readTest()).json()).toMatchObject({
      state: "ended",
      result: "done",
      found: [{ name: "Wants a demo", type: "yes_no", answer: true }],
    });
    const row = await env.DB.prepare("SELECT * FROM audit_log WHERE action = 'call_words.test'").first();
    expect(JSON.stringify(row)).toContain(NEHA);
    expect(JSON.stringify(row)).not.toContain("9810004417");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM calls").first("n")).toBe(0);
  });

  it("rings once where the same press is sent twice, and again for another", async () => {
    const { revision } = await read();
    const press = (key: string) =>
      request(ops, `${PATH}/test`, {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({ to: NEHA, language: "en", revision }),
      });
    const rung = () =>
      env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'call_words.test'").first<number>("n");
    const [first, again] = ["made-up-press-1", "made-up-press-2"];
    const answers = [await press(first), await press(first)];
    const told = await Promise.all(answers.map(async (each) => [each.status, await each.json()]));
    expect(told).toEqual([told[0], told[0]]);
    expect(told[0]).toEqual([200, { state: "calling", call: "call-1" }]);
    expect(await rung()).toBe(1);
    await press(again);
    expect(await rung()).toBe(2);
  });

  it("leaves the provider's name for it nowhere in the log, by which it could be read again", async () => {
    placedAs = crypto.randomUUID();
    await test();
    expect((await readTest(placedAs)).status).toBe(200);
    const { results } = await env.DB.prepare("SELECT * FROM audit_log").all();
    expect(JSON.stringify(results)).toContain("/test/:call");
    expect(JSON.stringify(results)).not.toContain(placedAs);
  });

  it("tells nothing of a call that is no test of this step's", async () => {
    await test();
    expect((await readTest("call-1", "/api/flows/after/calls/other")).status).toBe(404);
    reference = "journey-1.ring.1";
    expect((await readTest()).status).toBe(404);
  });

  it("is refused with calls off, off the allowlist, with no mobile and while new words wait", async () => {
    expect(await errorOf(await test({ to: "nobody@maneman.test" }))).toEqual([400, "invalid_request", "to"]);
    ops = opsWith(provider, ["+919810004418"]);
    expect(await errorOf(await test())).toEqual([409, "not_ready"]);
    ops = opsWith(null);
    expect((await read()).calls_on).toBe(false);
    expect(await errorOf(await test())).toEqual([503, "unavailable"]);
    ops = opsWith(provider);
    await callOf(await write(TWO));
    expect(await errorOf(await test())).toEqual([409, "superseded"]);
    expect(reference).toBeNull();
  });

  it("is refused as every change of the words is, once the flow is locked", async () => {
    await env.DB.prepare("UPDATE flows SET locked = 1 WHERE id = 'after'").run();
    const refused = [await test(), await write(TWO), await move("approve"), await move("give-up"), await goBack()];
    for (const answer of refused) expect(await errorOf(answer)).toEqual([409, "not_changeable"]);
    expect(reference).toBeNull();
  });
});
