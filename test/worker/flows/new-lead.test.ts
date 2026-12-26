// A whole flow ops write from nothing over the console's API: messages and calls of their own, side by side
// (docs/decisions/0436-flows-as-data.md), approved, published, then walked by the engine by what each person did. Everyone
// is made up. NOW is Monday 21 September 2026, noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { publishDraft } from "../../../src/domain/flows/drafts.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import type { App } from "../../../src/http/context.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { FlowDefinition } from "../../../src/policy/flows.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { limits, run } from "../calls/someone-to-call.ts";
import { LINES, type Ending, type Line } from "../calls/two-providers.ts";
import { aConsent, aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { approve as approveKind } from "../calls/made-up-agents.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { namesOf } from "../../../src/providers/calling/bolna-questions.ts";
import { passAll } from "../messages/own-message-fixtures.ts";
import { config, log } from "../messages/visit-messages-fixtures.ts";
import { post } from "../ops/staff-fixtures.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { FIGURES } from "./timed-pass.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c3";
const MOBILE = "+919810000071";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const HOUR = 60;
const DAY = 24 * HOUR;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let ops: App;
let line: Line;

interface Shown {
  readonly mark: string;
  readonly on: boolean;
  readonly versions: readonly { readonly definition: FlowDefinition }[];
}
/** The flow, by the ID it was added with. */
let added: string;
const flow = async () => (await (await request(ops, `/api/flows/${added}`)).json<{ flow: Shown }>()).flow;
const inFull = async (answer: Response): Promise<unknown[]> => {
  const { error } = await answer.json<{ error?: { code: string; fields?: string[] } }>();
  return error === undefined ? [answer.status] : [answer.status, error.code, ...(error.fields ?? [])];
};
const write = async (what: "draft" | "publish", more: object = {}) =>
  inFull(await post(ops, `/api/flows/${added}/${what}`, { based_on: (await flow()).mark, ...more }));

/** A message of ops' own, added as its form adds it: its ID. */
async function aMessage(name: string, en: string, button: string | null = null): Promise<string> {
  const words = {
    en: { text: `Hi {{1}}, ${en}`, button },
    hi: { text: "नमस्ते {{1}}, आपसे बात करके अच्छा लगेगा।", button: button === null ? null : "दिन चुनें" },
  };
  const answer = await post(ops, "/api/flow-messages", { flow: added, name, kind: "visit", words });
  if (answer.status !== 201) throw new Error(await answer.text());
  return (await answer.json<{ message: { message: string } }>()).message.message;
}

const WORDS = {
  script: { en: "This is the assistant from Mane Man, {{1}}.", hi: "मैं मेन मैन से बोल रहा हूँ, {{1}}।" },
  call_kind: "demo_booking",
  asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
  tries: 1,
  hours_apart: 2,
  longest: { days: 1 },
} as const;
const callPath = (step: string) => `/api/flows/${added}/calls/${step}/words`;
/** A call's words, sent before any draft has the step, as its form sends them. */
async function callWords(step: string): Promise<void> {
  const answer = await request(ops, callPath(step), {
    method: "PATCH",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ words: WORDS, revision: null }),
  });
  expect(answer.status).toBe(200);
}
async function approveCall(step: string): Promise<void> {
  const { call } = await (await request(ops, callPath(step))).json<{ call: { revision: string } }>();
  expect(await inFull(await post(ops, `${callPath(step)}/approve`, { revision: call.revision }))).toEqual([200]);
}

type Messages = Readonly<Record<"thanks" | "tried" | "suits" | "book" | "thinking", string>>;
const message = (id: keyof Messages, templates: Messages, next: string, more: object = {}) => ({
  ...{ id, kind: "message", template: templates[id], goes: "any_time", late: "any", next },
  ...more,
});
const call = (id: string, name: string, next: string) => ({
  ...{
    id,
    kind: "call",
    call_kind: "demo_booking",
    name,
    script: { en: "", hi: "" },
    asks: [],
    tries: 1,
    hours_apart: 2,
  },
  ...{ hours: { from: 9, to: 21 }, longest: { days: 1 }, if_none: next, next },
});
const ends = (of: string, spoke: string, otherwise: string) => ({
  id: `${of}_ended`,
  kind: "branch",
  paths: [
    { when: [{ step: of, result: "done" }], next: spoke },
    { when: [{ step: of, result: "asked_for_person" }], next: "care" },
    {
      when: [
        { step: of, result: "asked_not_to_be_called" },
        { step: of, result: "wrong_number" },
      ],
      next: "nothing",
    },
  ],
  otherwise,
});

/** "New lead" as it is drawn, its calls with no words yet and nothing asked of what they find out. */
const newLead = (templates: Messages) => ({
  starts: [
    { event: "number_left", often: "once_a_person" },
    { event: "messaged_us", often: "once_a_person" },
  ],
  only_for: [],
  leaves: [],
  falls: [
    { id: "wrote", happens: "replied", next: "care" },
    { id: "booked", happens: "next_visit_booked", next: "end" },
  ],
  steps: [
    message("thanks", templates, "went"),
    {
      id: "went",
      kind: "branch",
      paths: [{ when: [{ step: "thanks", result: "not_sent" }], next: "first" }],
      otherwise: "hour",
    },
    { id: "hour", kind: "wait", until: { after: { step: "thanks" }, by: { hours: 1 } }, next: "first" },
    call("first", "First call", "first_ended"),
    ends("first", "book", "tried"),
    message("tried", templates, "next_day"),
    {
      id: "next_day",
      kind: "wait",
      until: { after: { step: "tried" }, by: { days: 1 }, at: "10:00" },
      next: "second",
    },
    call("second", "Second call", "second_ended"),
    ends("second", "book", "suits"),
    message("suits", templates, "end"),
    message("book", templates, "two_days"),
    { id: "two_days", kind: "wait", until: { after: { step: "book" }, by: { days: 2 } }, next: "thinking" },
    message("thinking", templates, "end", { goes: "from_reminder_hour", late: "same_day" }),
    { id: "end", kind: "end", outcome: "done" },
    { id: "care", kind: "end", outcome: "care_task" },
    { id: "nothing", kind: "end", outcome: "nothing_sent" },
  ],
});

/** The same, with its last branch: whether they want a demo, by whichever call found out. */
const asksOfADemo = (definition: FlowDefinition) => ({
  ...definition,
  steps: [
    ...definition.steps.map((step) =>
      step.kind === "branch" && step.id.endsWith("_ended")
        ? { ...step, paths: step.paths.map((path) => (path.next === "book" ? { ...path, next: "wants" } : path)) }
        : step,
    ),
    {
      id: "wants",
      kind: "branch",
      paths: [
        {
          when: [
            { step: "first", answer: "wants", is: false },
            { step: "second", answer: "wants", is: false },
          ],
          next: "nothing",
        },
      ],
      otherwise: "book",
    },
  ],
});

let names: ReadonlyMap<string, string>;

const HELD = [409, "not_ready", "new_words"];
/** The steps whose words hold the draft back. */
async function toApprove(): Promise<string[]> {
  const by = { actor: { kind: "staff", id: "ravi" }, requestId: "held", now: NOW } as const;
  const edit = { id: added, based_on: (await flow()).mark, others: {}, callsOn: true, ...by };
  const held = await publishDraft(env.DB, edit, createLogger());
  if (held.kind !== "faults") throw new Error(held.kind);
  return held.faults.map((fault) => (fault.check === "new_words" ? fault.step : fault.check)).toSorted();
}

/** Added, written, approved by us and by WhatsApp, and published, each step of it as the console takes it. */
async function publishNewLead(): Promise<void> {
  const starts = [{ event: "number_left", often: "once_a_person" }];
  const answer = await post(ops, "/api/flows", { name: "New lead", starts, only_for: [] });
  if (answer.status !== 201) throw new Error(await answer.text());
  added = (await answer.json<{ flow: { id: string } }>()).flow.id;
  const templates = {
    thanks: await aMessage("Thanks for getting in touch", "thanks for getting in touch."),
    tried: await aMessage("We tried to call", "we just tried to call."),
    suits: await aMessage("Whenever suits you", "we could not reach you."),
    book: await aMessage("Book your free demo", "it was good to talk.", "Pick a day"),
    thinking: await aMessage("Still thinking it over?", "your free demo is still open.", "Pick a day"),
  };
  names = new Map(Object.entries(templates).map(([step, template]) => [template, step]));
  await callWords("first");
  await callWords("second");
  expect(await write("draft", { definition: newLead(templates) })).toEqual([200]);

  // Nothing of it goes out before each of its words has had its yes.
  expect(await write("publish")).toEqual(HELD);
  expect(await toApprove()).toEqual(["book", "first", "second", "suits", "thanks", "thinking", "tried"]);
  await approveCall("first");
  await approveCall("second");
  const { versions } = await flow();
  const draft = versions[0]?.definition;
  if (draft === undefined) throw new Error("no draft");
  expect(await write("draft", { definition: asksOfADemo(draft) })).toEqual([200]);
  expect(await write("publish")).toEqual(HELD);
  expect(await toApprove()).toEqual(["book", "suits", "thanks", "thinking", "tried"]);
  for (const template of names.keys()) {
    await run("UPDATE message_wordings SET name = ?1 || '_w1' WHERE message = ?1", template);
    await passAll(template);
  }
  // Nor while no call is placed at all: whoever came to one would wait for nothing.
  const placed = ops;
  ops = appFor("local", fakeDependencies(), {}, "ops");
  expect(await write("publish")).toEqual([409, "not_ready", "calls_off"]);
  ops = placed;
  expect(await write("publish")).toEqual([200]);
  expect((await flow()).on).toBe(true);
}

/** A minute as the cron has it: the flow's steps, then its calls. */
async function minute(at: number): Promise<void> {
  const pass = () =>
    Promise.resolve(passOf({ db: env.DB, now: later(at), log: createLogger(), hours: 18, figures: FIGURES }));
  await serveMadeFlows(env.DB, pass, await madeSources(env.DB));
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
  await serveCalls(env.DB, pass, await madeSources(env.DB), { ...calling, budget: createCallBudget(40) });
}
const minutes = async (...at: number[]) => {
  for (const each of at) await minute(each);
};
/** The call made last ends so, and the flow has gone on by it. */
const FINDS = [{ key: "wants", name: "Wants a demo", type: "yes_no" as const }];
/** What the provider calls that answer. */
const [WANTS = ""] = namesOf({ finds: FINDS, scorecard: [], never: [] }).answers.keys();

async function callEnds(at: number, ending: Ending): Promise<void> {
  line.ends(line.asked.at(-1)?.reference ?? "", ending);
  await minutes(at, at + 1);
}
/** What they were sent, by the step that sent it. */
const told = async () =>
  (
    await env.DB.prepare("SELECT step FROM flow_steps_done WHERE result = 'sent' ORDER BY at, step").all<{
      step: string;
    }>()
  ).results.map(({ step }) => step);
const sentCount = () => env.DB.prepare("SELECT COUNT(*) AS n FROM outbound_messages").first<number>("n");
const outcome = () => env.DB.prepare("SELECT outcome FROM flow_runs").first<string>("outcome");

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await approveKind("demo_booking", { finds: FINDS });
  // The line's agent carries the kind's first version.
  await env.DB.prepare(
    `UPDATE call_kind_versions SET shape = (SELECT n.shape FROM call_kind_versions n WHERE n.kind_id = 'demo_booking'
       ORDER BY n.version DESC LIMIT 1) WHERE kind_id = 'demo_booking'`,
  ).run();
  line = LINES[0][1]();
  ops = appFor("local", fakeDependencies({ calling: line.provider }), {}, "ops");
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await aConsent(PERSON);
  await publishNewLead();
  const at = later(1).toISOString();
  await aLead(PERSON, { source: "form", created_at: at, number_proved_at: at });
});

describe("New lead, written whole by ops", () => {
  it("thanks them, rings an hour later, and sends the demo to who wants one, with a last word two days on", async () => {
    await minutes(2, 3, 59);
    expect(await told()).toEqual(["thanks"]);
    expect(line.asked).toEqual([]);
    await minutes(63, 64);
    expect(line.asked).toMatchObject([{ mobileE164: MOBILE, script: "This is the assistant from Mane Man, Karan." }]);
    await callEnds(67, { result: "done", seconds: 70, answers: { [WANTS]: true } });
    expect(await told()).toEqual(["thanks", "book"]);
    // Six in the evening, two days on.
    await minutes(2 * DAY + 5 * HOUR);
    expect(await told()).toEqual(["thanks", "book"]);
    await minutes(2 * DAY + 6 * HOUR + 1, 2 * DAY + 6 * HOUR + 2);
    expect(await told()).toEqual(["thanks", "book", "thinking"]);
    expect([await outcome(), await sentCount(), line.asked.length]).toEqual(["done", 3, 1]);
  });

  it("rings a second time the next day from 10 am where nobody answered, and goes on by what that one found", async () => {
    await minutes(2, 63, 64);
    await callEnds(67, { result: "no_answer" });
    expect(await told()).toEqual(["thanks", "tried"]);
    // One minute to ten the next morning, then ten.
    await minutes(DAY - 2 * HOUR - 1);
    expect(line.asked).toHaveLength(1);
    await minutes(DAY - 2 * HOUR, DAY - 2 * HOUR + 1);
    expect(line.asked).toHaveLength(2);
    await callEnds(DAY - 2 * HOUR + 4, { result: "done", seconds: 40, answers: { [WANTS]: false } });
    expect([await told(), await outcome()]).toEqual([["thanks", "tried"], "nothing_sent"]);
  });

  it("leaves a last message where neither call reached them", async () => {
    await minutes(2, 63, 64);
    await callEnds(67, { result: "busy" });
    await minutes(DAY - 2 * HOUR, DAY - 2 * HOUR + 1);
    await callEnds(DAY - 2 * HOUR + 4, { result: "voicemail" });
    expect([await told(), await outcome()]).toEqual([["thanks", "tried", "suits"], "done"]);
  });

  it.each([
    ["asked for a person", "asked_for_person", "care_task"],
    ["asked not to be called", "asked_not_to_be_called", "nothing_sent"],
    ["is another's number", "wrong_number", "nothing_sent"],
  ] as const)("sends nothing more to who %s", async (_, result, ended) => {
    await minutes(2, 63, 64);
    await callEnds(67, { result, seconds: 20 });
    expect([await told(), await outcome()]).toEqual([["thanks"], ended]);
  });

  it("lets go of who replies, and rings them no more", async () => {
    await minutes(2);
    const wrote = { mobileE164: MOBILE, text: "Ring me on Friday", providerMessageId: null, at: later(20) };
    await fileInbound(env.DB, wrote);
    await minutes(21, 63, 64, 65);
    expect([line.asked, await told(), await outcome()]).toEqual([[], ["thanks"], "left"]);
  });

  it("ends for who books a demo before the call", async () => {
    await minutes(2);
    await aTechnician({ id: "t1" });
    const visit = { id: "visit-1", person_id: PERSON, type: "consultation", status: "scheduled" } as const;
    await aVisit({
      ...{ ...visit, technician_id: "t1", first_seen_at: later(20).toISOString() },
      window_start: later(3 * DAY).toISOString(),
    });
    await minutes(21, 63, 64, 65);
    expect([line.asked, await told(), await outcome()]).toEqual([[], ["thanks"], "left"]);
  });

  it("rings at once whoever the first message could not go to", async () => {
    await aConsent(PERSON, { granted: 0, created_at: later(1).toISOString(), source: "whatsapp_stop" });
    await minutes(2, 3, 4);
    expect(await told()).toEqual([]);
    // Its row is written all the same, and let go of as it would be sent.
    const id = (await env.DB.prepare("SELECT id FROM outbound_messages").first<string>("id")) ?? "";
    await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps: fakeDependencies(), log, messageId: id });
    expect(await env.DB.prepare("SELECT state FROM outbound_messages").first("state")).toBe("skipped");
    expect(line.asked).toHaveLength(1);
  });
});
