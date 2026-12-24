// The console's API for the messages and calls ops write themselves (src/routes/ops/flow-messages.ts,
// src/routes/ops/call-words.ts, and src/routes/ops/message-words.ts for their words). All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { captureLogs } from "../basics.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { passAll, STOP } from "./own-message-fixtures.ts";

let ops: App;
beforeEach(async () => {
  await markDatabase();
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

const ask = (method: string, path: string, body?: object) =>
  request(ops, `/api/${path}`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [response.status, error.code, error.fields];
};

interface Own {
  message: string;
  kind: string;
  kind_locked: boolean;
  consent: string;
  about_visit: boolean;
  locked: boolean;
  revision: string;
}
interface Words {
  standing: string | null;
  going: { en: object | null; revision: string | null };
  new: { en: { text: string; buttons: { label: string; locked: boolean }[] } } | null;
  history: object[];
  details: { name: string }[];
  revision: string | null;
}
const ownOf = async (response: Response) => (await response.json<{ message: Own }>()).message;
const wordsOf = async (id: string) =>
  (await (await ask("GET", `message-words/${id}`)).json<{ message: Words }>()).message;

const FLOW = "after";
const EN = "Hi {{1}}, sorry this day went.\nPick another: {{3}}";
const adding = (changes: object = {}) => ({
  flow: FLOW,
  name: "Pick another day",
  kind: "promotional",
  words: {
    en: { text: EN, button: "Pick a day" },
    hi: { text: "नमस्ते {{1}}, यह दिन नहीं रहा।\nदूसरा दिन चुनें: {{3}}", button: "दिन चुनें" },
  },
  ...changes,
});
const add = async (changes: object = {}) => {
  const answer = await ask("POST", "flow-messages", adding(changes));
  expect(answer.status).toBe(201);
  return ownOf(answer);
};

/** Has a flow send a message, its step or the whole of it locked as given. */
const inFlow = (template: string, locked: 0 | 1) =>
  env.DB.prepare(
    `UPDATE flow_versions SET definition = json_set(definition, '$.steps[' ||
       (SELECT s.key FROM json_each(definition, '$.steps') s WHERE s.value ->> 'kind' = 'message' LIMIT 1) ||
       '].template', ?2) WHERE flow_id = ?1`,
  )
    .bind(FLOW, template)
    .run()
    .then(() => env.DB.prepare("UPDATE flows SET locked = ?2 WHERE id = ?1").bind(FLOW, locked).run());

/** Has every version of the flow start from one event. */
const startedBy = (event: string) =>
  env.DB.prepare("UPDATE flow_versions SET definition = json_set(definition, '$.starts', json(?2)) WHERE flow_id = ?1")
    .bind(FLOW, JSON.stringify([{ event, often: "every_time" }]))
    .run();

describe("a message ops add", () => {
  it("answers with the consent its kind brings, and refuses one that is given", async () => {
    expect(await add()).toMatchObject({ consent: "whatsapp_launches", kind_locked: false, locked: false });
    expect(await add({ kind: "visit" })).toMatchObject({ consent: "whatsapp_visits" });
    const given = await ask("POST", "flow-messages", adding({ consent: "whatsapp_visits" }));
    expect((await errorOf(given)).slice(0, 2)).toEqual([400, "invalid_request"]);
    const { messages } = await (await ask("GET", "flow-messages")).json<{ messages: Own[] }>();
    expect(messages.map(({ consent }) => consent).sort()).toEqual(["whatsapp_launches", "whatsapp_visits"]);
  });

  it("is given its stop button, and is read back as ops wrote it", async () => {
    const { message } = await add();
    const words = await wordsOf(message);
    expect(words.new?.en).toMatchObject({
      text: EN,
      buttons: [
        { label: "Pick a day", locked: false },
        { label: STOP.en, locked: true },
      ],
    });
    expect(words).toMatchObject({ standing: "draft", going: { en: null, revision: null } });
    expect(words.details.map(({ name }) => name)).toContain("booking link");
  });

  it("names the language and what is wrong in it, and a flow that is not there", async () => {
    const words = { en: { text: "Hi {{1}}, come for Rs. 500 today.", button: null }, hi: null };
    const refused = await ask("POST", "flow-messages", adding({ words }));
    expect(await errorOf(refused)).toEqual([400, "invalid_request", ["en.text.price"]]);
    for (const button of [` ${STOP.en.toUpperCase()}`, `${STOP.en}.`, "Stop  these mess\u200Bages"]) {
      const stops = { en: { text: EN, button }, hi: null };
      expect(await errorOf(await ask("POST", "flow-messages", adding({ words: stops })))).toEqual([
        ...[400, "invalid_request"],
        ["en.labels.stop"],
      ]);
    }
    const nowhere = await ask("POST", "flow-messages", adding({ flow: "nowhere" }));
    expect(await errorOf(nowhere)).toEqual([404, "not_found", undefined]);
  });

  it("is given new words and approved in no flow, by the routes every message's words have", async () => {
    const { message } = await add();
    const { revision } = await wordsOf(message);
    const text = `${EN}\nSee you soon.`;
    const given = { language: "en", text, labels: ["Pick a day", STOP.en], revision, going_revision: null };
    expect((await ask("PATCH", `message-words/${message}`, given)).status).toBe(200);
    const now = await wordsOf(message);
    expect(now.new?.en.text).toBe(text);
    const approval = await ask("POST", `message-words/${message}/approve`, { revision: now.revision });
    expect(approval.status).toBe(200);
    expect((await wordsOf(message)).standing).toBe("approved");
  });

  it("is approved only with as many buttons in both languages", async () => {
    const { message } = await add({ words: { ...adding().words, en: { text: EN, button: null } } });
    const { revision } = await wordsOf(message);
    const approval = await ask("POST", `message-words/${message}/approve`, { revision });
    expect(await errorOf(approval)).toEqual([400, "invalid_request", ["buttons"]]);
  });

  it("keeps the only words it has, to approve or going out", async () => {
    const { message } = await add();
    const { revision } = await wordsOf(message);
    const givenUp = await ask("POST", `message-words/${message}/give-up`, { revision });
    expect(await errorOf(givenUp)).toEqual([409, "not_changeable", undefined]);
    await passAll(message);
    const { going, history } = await wordsOf(message);
    expect(history).toHaveLength(1);
    const back = await ask("POST", `message-words/${message}/go-back`, { revision: going.revision });
    expect(await errorOf(back)).toEqual([409, "not_changeable", undefined]);
  });
});

describe("a change of a message ops wrote", () => {
  it("to another kind changes its consent, and is refused over an older one", async () => {
    const { message, revision } = await add();
    const change = { name: "Another day", kind: "visit", revision };
    const answer = await ownOf(await ask("PATCH", `flow-messages/${message}`, change));
    expect(answer).toMatchObject({ kind: "visit", consent: "whatsapp_visits" });
    expect(await errorOf(await ask("PATCH", `flow-messages/${message}`, change))).toEqual([
      409,
      "superseded",
      undefined,
    ]);
  });

  it("to another kind is refused while a flow that is on sends it, and to another name is not", async () => {
    const { message, revision } = await add();
    await inFlow(message, 0);
    const change = { name: "Another day", kind: "visit", revision };
    expect(await errorOf(await ask("PATCH", `flow-messages/${message}`, change))).toEqual([409, "in_use", undefined]);
    const renamed = await ask("PATCH", `flow-messages/${message}`, { ...change, kind: "promotional" });
    expect(renamed.status).toBe(200);
  });

  it.each(["\u200B\u2060", "Pick\u202Eyad a", "Pick\u2066 a day", "—"])("to the name %j is refused", async (name) => {
    const { message, revision } = await add();
    const answer = await ask("PATCH", `flow-messages/${message}`, { name, kind: "promotional", revision });
    expect((await errorOf(answer)).slice(0, 2)).toEqual([400, "invalid_request"]);
  });

  it("to say the visit's day is taken once the flow that sends it starts from a visit, one cancelled too", async () => {
    await startedBy("number_left");
    const { message, about_visit: says } = await add({ kind: "visit" });
    expect(says).toBe(false);
    await inFlow(message, 0);
    await startedBy("visit_cancelled");
    const { messages } = await (await ask("GET", "flow-messages")).json<{ messages: Own[] }>();
    expect(messages).toMatchObject([{ message, about_visit: true }]);
    const { revision, details } = await wordsOf(message);
    expect(details.map(({ name }) => name)).toContain("visit day");
    const given = { language: "en", text: "Hi {{1}}, sorry {{2}} went.\nPick another: {{3}}", labels: ["Pick a day"] };
    const over = { revision, going_revision: null };
    expect((await ask("PATCH", `message-words/${message}`, { ...given, ...over })).status).toBe(200);
  });

  it("to say the visit's day is refused once a flow about no visit sends it", async () => {
    const day = { en: { text: "Hi {{1}}, see you on {{2}} then.", button: null }, hi: null };
    await startedBy("visit_booked");
    const { message, about_visit: says } = await add({ kind: "visit", words: day });
    expect(says).toBe(true);
    await inFlow(message, 0);
    await startedBy("number_left");
    const { messages } = await (await ask("GET", "flow-messages")).json<{ messages: Own[] }>();
    expect(messages).toMatchObject([{ message, about_visit: false }]);
    const { revision, details } = await wordsOf(message);
    expect(details.map(({ name }) => name)).not.toContain("visit day");
    const given = { language: "en", text: "Hi {{1}}, see you {{2}} then.", labels: [], revision, going_revision: null };
    const refused = await ask("PATCH", `message-words/${message}`, given);
    expect(await errorOf(refused)).toEqual([400, "invalid_request", ["text.visit_day"]]);
    const hindi = { ...given, language: "hi", text: "नमस्ते {{1}}, जल्द मिलते हैं।" };
    expect((await ask("PATCH", `message-words/${message}`, hindi)).status).toBe(200);
    const approval = { revision: (await wordsOf(message)).revision };
    const unapproved = await ask("POST", `message-words/${message}/approve`, approval);
    expect(await errorOf(unapproved)).toEqual([400, "invalid_request", ["text.visit_day"]]);
  });

  it("is refused, as its words' is, while a flow that has it is locked", async () => {
    const { message, revision } = await add();
    await inFlow(message, 0);
    const change = { name: "Another day", kind: "promotional", revision };
    const renamed = await ownOf(await ask("PATCH", `flow-messages/${message}`, change));
    await inFlow(message, 1);
    const again = await ask("PATCH", `flow-messages/${message}`, { ...change, revision: renamed.revision });
    expect(await errorOf(again)).toEqual([409, "not_changeable", undefined]);
    const approval = { revision: (await wordsOf(message)).revision };
    const approved = await ask("POST", `message-words/${message}/approve`, approval);
    expect(await errorOf(approved)).toEqual([409, "not_changeable", undefined]);
  });
});

describe("a copy", () => {
  it("of one of the app's own keeps its kind, and of one that goes at once is none", async () => {
    const answer = await ask("POST", "flow-messages/copy", { from: "fit_nudge_v1", name: "Nudge again" });
    const { message, revision, ...copy } = await ownOf(answer);
    expect(copy).toMatchObject({ kind: "promotional", kind_locked: true, consent: "whatsapp_launches" });
    const change = await ask("PATCH", `flow-messages/${message}`, { name: "Nudge again", kind: "visit", revision });
    expect(await errorOf(change)).toEqual([400, "invalid_request", ["kind"]]);
    const none = await ask("POST", "flow-messages/copy", { from: "login_code_v1", name: "A code" });
    expect(await errorOf(none)).toEqual([404, "not_found", undefined]);
  });
});

describe("a call's words", () => {
  const PATH = `flows/${FLOW}/calls/ring/words`;
  const words = {
    script: { en: "Hello {{1}}, is now a good time?", hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?" },
    asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
    tries: 3,
    hours_apart: 2,
    longest: { days: 1 },
  };
  interface Call {
    locked: boolean;
    approved: { words: object } | null;
    draft: { words: object } | null;
    revision: string | null;
  }
  const callOf = async (response: Response) => (await response.json<{ call: Call }>()).call;

  it("are given, approved once for both languages, and are then the flow's", async () => {
    expect(await callOf(await ask("GET", PATH))).toMatchObject({ going: null, new: null, revision: null });
    const draft = await callOf(await ask("PATCH", PATH, { words, revision: null }));
    expect(draft).toMatchObject({ going: null, new: { words }, standing: "draft" });
    const approved = await callOf(await ask("POST", `${PATH}/approve`, { revision: draft.revision }));
    expect(approved).toMatchObject({ going: null, new: { words }, standing: "approved" });
    const again = await ask("POST", `${PATH}/approve`, { revision: draft.revision });
    expect(await errorOf(again)).toEqual([409, "superseded", undefined]);
  });

  it("are refused with what is wrong, over older ones, and with no Hindi to approve", async () => {
    const [wants] = words.asks;
    const twice = await ask("PATCH", PATH, { words: { ...words, asks: [wants, wants] }, revision: null });
    expect(await errorOf(twice)).toEqual([400, "invalid_request", ["asks.1.name.asked_twice"]]);
    const many = Array.from({ length: 21 }, (_, index) => ({ ...wants, key: `k${String(index)}` }));
    const tooMany = await ask("PATCH", PATH, { words: { ...words, asks: many }, revision: null });
    expect(await errorOf(tooMany)).toEqual([400, "invalid_request", ["asks.too_many"]]);
    const english = { ...words, script: { ...words.script, hi: "" } };
    const { revision } = await callOf(await ask("PATCH", PATH, { words: english, revision: null }));
    expect(await errorOf(await ask("PATCH", PATH, { words, revision: null }))).toEqual([409, "superseded", undefined]);
    const approval = await ask("POST", `${PATH}/approve`, { revision });
    expect(await errorOf(approval)).toEqual([400, "invalid_request", ["hi"]]);
  });

  it("are refused in a locked flow, and in none", async () => {
    await env.DB.prepare("UPDATE flows SET locked = 1 WHERE id = ?1").bind(FLOW).run();
    expect(await callOf(await ask("GET", PATH))).toMatchObject({ locked: true });
    const locked = await ask("PATCH", PATH, { words, revision: null });
    expect(await errorOf(locked)).toEqual([409, "not_changeable", undefined]);
    expect(await errorOf(await ask("GET", "flows/nowhere/calls/ring/words"))).toEqual([404, "not_found", undefined]);
  });
});
