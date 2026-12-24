// The console's API for a message's new words (src/routes/ops/message-words.ts;
// docs/decisions/0442-new-wording-goes-to-whatsapp.md), with MSG91 faked: what a reader is told in each state, and what
// each refusal says. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { HINDI_BUTTONS } from "../../../src/config/hindi-templates.ts";
import type { App } from "../../../src/http/context.ts";
import { SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { fakeFetch, json, NOW } from "../basics.ts";
import { appFor, fakeDependencies, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";
import { changed } from "./wording-fixtures.ts";

const DEMO = "consultation_booked_v1";

interface Words {
  text: string;
  buttons: { kind: string; label: string; locked: boolean }[];
}
interface New extends Words {
  status: string;
  reason: string | null;
  set: { by: string; at: string } | null;
}
type Did = { by: string; at: string } | null;
interface Message {
  message: string;
  locked: boolean;
  standing: string | null;
  going: { en: Words | null; hi: Words | null; approved: Did; revision: string | null };
  history: { en: Words | null; hi: Words | null; approved: Did }[];
  new: { en: New | null; hi: New | null; approved: Did; went_out: string | null } | null;
  hindi_buttons: Words["buttons"] | null;
  details: { number: number; name: string; en: string; hi: string }[];
  revision: string | null;
  submits: boolean;
}

let ops: App;
let sent: { language: string }[];

/** The console's app, MSG91 taking what it is sent; `submits` as the environment's setting has it. */
function opsWith(submits: boolean): App {
  const { fetch } = fakeFetch({
    [SUBMIT_URL]: ({ body }) => {
      sent.push(JSON.parse(body) as { language: string });
      return json({ hasError: false, status: "success" });
    },
  });
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null, submitsWords: submits };
  return appFor("local", fakeDependencies({ fetch }), { messaging: { ...LOCAL_SETTINGS.messaging, msg91 } }, "ops");
}

beforeEach(async () => {
  await markDatabase();
  sent = [];
  ops = opsWith(true);
});

const write = (method: string, path: string, body: object) =>
  request(ops, `/api/message-words/${path}`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

const messageOf = async (response: Response) => (await response.json<{ message: Message }>()).message;
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [response.status, error.code, error.fields];
};
const read = async (message = DEMO) => messageOf(await request(ops, `/api/message-words/${message}`));

/** An edit of the words there are, the new ones where there are any. */
async function edit(language: "en" | "hi", changes: object = {}) {
  const now = await read();
  const words = now.new?.[language] ?? now.going[language] ?? now.going.en;
  return write("PATCH", DEMO, {
    language,
    text: changed(words?.text ?? "", language),
    labels: words?.buttons.map(({ label }) => label),
    revision: now.revision,
    going_revision: now.going.revision,
    ...changes,
  });
}
const approve = async (revision?: string | null) =>
  write("POST", `${DEMO}/approve`, { revision: revision ?? (await read()).revision });

const standings = async () => {
  const answer = await request(ops, "/api/message-words");
  const { messages } = await answer.json<{ messages: Pick<Message, "message" | "locked" | "standing">[] }>();
  return new Map(messages.map((each) => [each.message, each]));
};
const mark = (language: string, status: string, reason: string | null = null) =>
  env.DB.prepare("UPDATE message_wording_texts SET status = ?1, reason = ?2 WHERE language = ?3")
    .bind(status, reason, language)
    .run();

describe("the messages listed", () => {
  it("are those the flows send, a locked one told as it, with where new words stand", async () => {
    const before = await standings();
    expect(before.get(DEMO)).toEqual({ message: DEMO, locked: false, standing: null });
    expect(before.get("login_code_v1")).toMatchObject({ locked: true });
    await edit("en");
    expect((await standings()).get(DEMO)?.standing).toBe("draft");
    await approve();
    expect((await standings()).get(DEMO)?.standing).toBe("with_whatsapp");
    await mark("hi", "refused", "NOT_RECEIVED");
    expect([(await standings()).get(DEMO)?.standing, (await read()).standing]).toEqual([
      "not_received",
      "not_received",
    ]);
    await mark("en", "refused", "SCAM");
    expect((await standings()).get(DEMO)?.standing).toBe("refused");
    await mark("hi", "passed");
    await mark("en", "passed");
    expect((await standings()).get(DEMO)?.standing).toBeNull();
  });
});

describe("one message", () => {
  it("has the words going out beside the new ones, with who gave them", async () => {
    const before = await read();
    expect(before).toMatchObject({ locked: false, standing: null, new: null, revision: null, submits: true });
    const after = await messageOf(await edit("en"));
    expect(after.going).toEqual(before.going);
    expect(after.new?.en).toMatchObject({ status: "draft", reason: null, set: { at: NOW.toISOString() } });
    expect(after.new?.en?.text).toBe(`${before.going.en?.text ?? ""}\nSee you soon.`);
    expect(after.new?.hi).toMatchObject({ ...before.going.hi, status: "draft", set: null });
  });

  it("says why WhatsApp refused a language, in words", async () => {
    await edit("en");
    await approve();
    await mark("hi", "refused", "TAG_CONTENT_MISMATCH");
    expect((await read()).new?.hi).toMatchObject({ status: "refused", reason: "too much of it is in English" });
    await mark("hi", "refused", "A_NEW_CODE");
    expect((await read()).new?.hi).toMatchObject({ status: "refused", reason: null });
    await mark("hi", "refused", "The body may not end in a variable.");
    expect((await read()).new?.hi?.reason).toBe("The body may not end in a variable");
    for (const raw of ['{"code": 100, "message": "no"}', "other", "ERROR_131"]) {
      await mark("hi", "refused", raw);
      expect([raw, (await read()).new?.hi?.reason]).toEqual([raw, null]);
    }
  });

  it("says a language never reached WhatsApp, and not that it was refused for a reason", async () => {
    await edit("en");
    await approve();
    await mark("hi", "refused", "NOT_RECEIVED");
    expect((await read()).new?.hi).toMatchObject({ status: "not_received", reason: null });
  });

  it("names each detail its words say, with what it might say in each language", async () => {
    const { details, going } = await read();
    expect(details.map(({ number, name }) => [number, name])).toEqual([
      [1, "first name"],
      [3, "day"],
      [4, "arrival time"],
    ]);
    expect(details[1]).toMatchObject({ en: "Thu 24 Sep", hi: "गुरु 24 सितंबर" });
    for (const { number } of details) expect(going.en?.text).toContain(`{{${String(number)}}}`);
  });

  it("says who approved the new words, then the ones going out, and when new ones once went out", async () => {
    const { going: before } = await read();
    await edit("en");
    expect((await read()).new).toMatchObject({ approved: null, went_out: null });
    await approve();
    const by = (await read()).new?.approved;
    expect(by?.at).toBe(NOW.toISOString());
    await mark("en", "passed");
    await mark("hi", "passed");
    const { going, history, new: next } = await read();
    expect([next, going.approved]).toEqual([null, by]);
    expect(history).toEqual([
      { en: going.en, hi: going.hi, approved: by },
      { en: before.en, hi: before.hi, approved: null },
    ]);
    await env.DB.prepare("UPDATE message_wordings SET went_out_at = ?1").bind(NOW.toISOString()).run();
    await mark("hi", "refused", "PAUSED");
    expect(await read()).toMatchObject({ new: { went_out: NOW.toISOString() }, going: { approved: null } });
  });

  it("gives the buttons a first Hindi text has, their kinds and locked labels, until it has one", async () => {
    expect((await read()).hindi_buttons).toBeNull();
    const { going, hindi_buttons: buttons } = await read("fit_nudge_v1");
    expect(going.hi).toBeNull();
    expect(buttons?.map(({ kind, locked }) => [kind, locked])).toEqual(
      going.en?.buttons.map(({ kind, locked }) => [kind, locked]),
    );
    expect(buttons?.find(({ kind }) => kind === "stop")?.label).toBe(HINDI_BUTTONS.stop);
  });

  it("is told as with WhatsApp while a submission's answer is unknown", async () => {
    await edit("en");
    await approve();
    await mark("en", "asked");
    expect((await read()).new?.en?.status).toBe("with_whatsapp");
  });

  it("is not found where no flow sends it", async () => {
    for (const message of ["no_such_message", "stopped_v1"]) {
      expect((await request(ops, `/api/message-words/${message}`)).status).toBe(404);
    }
  });
});

describe("an edit", () => {
  it("is refused with what is wrong with it", async () => {
    expect(await errorOf(await edit("en", { text: "" }))).toEqual([400, "invalid_request", ["text.empty"]]);
    expect(await errorOf(await edit("en", { labels: [] }))).toEqual([400, "invalid_request", ["labels.locked"]]);
  });

  it("says it is a button's label that is wrong, and not the text", async () => {
    const linked = (await read()).going.en?.buttons.map(() => "See example.test");
    expect(await errorOf(await edit("en", { labels: linked }))).toEqual([400, "invalid_request", ["labels.link"]]);
    const labels = (await read()).going.en?.buttons.map(() => "Pay Rs. 500 now");
    expect(await errorOf(await edit("en", { labels }))).toEqual([400, "invalid_request", ["labels.price"]]);
    const long = labels?.map(() => "a".repeat(41));
    expect(await errorOf(await edit("en", { labels: long }))).toEqual([400, "invalid_request", ["labels.length"]]);
    const blank = labels?.map(() => " ");
    expect(await errorOf(await edit("en", { labels: blank }))).toEqual([400, "invalid_request", ["labels.empty"]]);
  });

  it("is refused once someone else changed the words", async () => {
    const { revision } = await messageOf(await edit("en"));
    await edit("hi");
    expect(await errorOf(await edit("en", { revision }))).toEqual([409, "superseded", undefined]);
  });

  it("is refused while WhatsApp has the words", async () => {
    await edit("en");
    await approve();
    expect(await errorOf(await edit("en"))).toEqual([409, "template_awaiting", undefined]);
  });

  it("and an approval keep in the log the flow and the step that send the message", async () => {
    await edit("en");
    await approve();
    const { results } = await env.DB.prepare(
      "SELECT detail FROM audit_log WHERE action LIKE 'message_words.%' ORDER BY rowid",
    ).all<{ detail: string }>();
    expect(results.map(({ detail }) => JSON.parse(detail) as object)).toEqual([
      expect.objectContaining({ flow: "booking", step: "demo_booked", language: "en" }),
      expect.objectContaining({ flow: "booking", step: "demo_booked", version: 1 }),
    ]);
  });

  it("and an approval are refused in a locked flow, and leave nothing behind", async () => {
    const given = { language: "en", text: "Hi", labels: [], revision: null, going_revision: null };
    expect(await errorOf(await write("PATCH", "login_code_v1", given))).toEqual([409, "not_changeable", undefined]);
    const approval = { revision: crypto.randomUUID() };
    const refused = await write("POST", "login_code_v1/approve", approval);
    expect(await errorOf(refused)).toEqual([409, "not_changeable", undefined]);
    expect(await env.DB.prepare("SELECT COUNT(*) FROM message_wordings").first("COUNT(*)")).toBe(0);
  });
});

describe("an approval", () => {
  it("sends both languages to WhatsApp, and none before it", async () => {
    await edit("en");
    expect(sent).toEqual([]);
    expect((await approve()).status).toBe(200);
    expect(sent.map(({ language }) => language)).toEqual(["en", "hi"]);
    expect((await read()).new).toMatchObject({ en: { status: "with_whatsapp" }, hi: { status: "with_whatsapp" } });
  });

  it("is kept, and says nothing was sent, where the environment sends none", async () => {
    ops = opsWith(false);
    await edit("en");
    await approve();
    expect(sent).toEqual([]);
    expect(await read()).toMatchObject({ submits: false, standing: "approved", new: { en: { status: "approved" } } });
    expect((await standings()).get(DEMO)?.standing).toBe("approved");
  });

  it("is refused a second time, and with no Hindi", async () => {
    const { revision } = await messageOf(await edit("en"));
    await env.DB.prepare("DELETE FROM message_wording_texts WHERE language = 'hi'").run();
    expect(await errorOf(await approve(revision))).toEqual([400, "invalid_request", ["hi"]]);
    await edit("hi", { text: (await read()).going.hi?.text });
    const now = (await read()).revision;
    expect((await approve(now)).status).toBe(200);
    expect(await errorOf(await approve(now))).toEqual([409, "superseded", undefined]);
    expect(sent).toHaveLength(2);
  });

  it.each(["with_whatsapp", "passed", "refused"])(
    "of words that never reached WhatsApp sends both again under another name, the other language %s",
    async (other) => {
      await edit("en");
      await approve();
      await mark("en", "refused", "NOT_RECEIVED");
      await mark("hi", other, other === "refused" ? "NOT_RECEIVED" : null);
      const lost = await read();
      expect(lost.standing).toBe("not_received");
      const answer = await approve(lost.revision);
      expect([answer.status, (await messageOf(answer)).new?.en]).toMatchObject([
        200,
        { text: lost.new?.en?.text, set: lost.new?.en?.set },
      ]);
      expect((await read()).standing).toBe("with_whatsapp");
      const { results } = await env.DB.prepare("SELECT name FROM message_wordings ORDER BY version").all();
      expect(results).toHaveLength(2);
      expect(results[0]?.name).not.toBe(results[1]?.name);
      expect(sent.map(({ language }) => language)).toEqual(["en", "hi", "en", "hi"]);
      expect(await errorOf(await approve(lost.revision))).toEqual([409, "superseded", undefined]);
    },
  );
});

describe("words that name a time", () => {
  const REMINDER = "visit_reminder_v1";
  /** The reminder's wait before a visit, in the version in force. */
  const goesBefore = (days: number) =>
    env.DB.prepare(
      `UPDATE flow_versions SET definition = replace(definition, '"before":"visit","by":{"days":1}', ?1) WHERE flow_id = 'day'`,
    )
      .bind(`"before":"visit","by":{"days":${String(days)}}`)
      .run();
  /** The reminder with its "tomorrow" as other words, in both languages, by ops. */
  async function reworded(en: string, hi: string): Promise<Message> {
    for (const [language, said] of Object.entries({ en, hi })) {
      const now = await read(REMINDER);
      const words = now.going[language as "en" | "hi"];
      const answer = await write("PATCH", REMINDER, {
        language,
        text: (words?.text ?? "").replace(/see you tomorrow|कल मिलते हैं/, said),
        labels: words?.buttons.map(({ label }) => label),
        revision: now.revision,
        going_revision: now.going.revision,
      });
      expect(answer.status).toBe(200);
    }
    return read(REMINDER);
  }
  const approveIt = ({ revision }: Message) => write("POST", `${REMINDER}/approve`, { revision });
  const REFUSED = [400, "invalid_request", ["text.untrue"]];

  it("are not approved where the wait in force denies them, in either language", async () => {
    const draft = await reworded("see you today", "मिलते हैं");
    expect(await errorOf(await approveIt(draft))).toEqual(REFUSED);
    expect(await errorOf(await approveIt(await reworded("see you then", "आज मिलते हैं")))).toEqual(REFUSED);
    expect(sent).toEqual([]);
    expect((await approveIt(await reworded("see you then", "मिलते हैं"))).status).toBe(200);
  });

  it("are not gone back to where the wait in force has come to deny them", async () => {
    await approveIt(await reworded("see you then", "मिलते हैं"));
    await mark("en", "passed");
    await mark("hi", "passed");
    const { going } = await read(REMINDER);
    const goBack = () => write("POST", `${REMINDER}/go-back`, { revision: going.revision });
    await goesBefore(3);
    expect(await errorOf(await goBack())).toEqual(REFUSED);
    expect((await read(REMINDER)).going).toEqual(going);
    await env.DB.prepare(
      `UPDATE flow_versions SET definition = replace(definition, '"by":{"days":3}', '"by":{"days":1}') WHERE flow_id = 'day'`,
    ).run();
    expect((await goBack()).status).toBe(200);
  });
});

describe("words let go", () => {
  const giveUp = (revision: string | null) => write("POST", `${DEMO}/give-up`, { revision });
  const goBack = (revision: string | null) => write("POST", `${DEMO}/go-back`, { revision });
  /** New words WhatsApp has passed in both languages. */
  async function passed(): Promise<Message> {
    await edit("en");
    await approve();
    await mark("en", "passed");
    await mark("hi", "passed");
    return read();
  }

  it("are given up while WhatsApp has them, and the message may be changed again", async () => {
    const before = await read();
    await edit("en");
    await approve();
    const { revision } = await read();
    const answer = await giveUp(revision);
    expect([answer.status, await messageOf(answer)]).toEqual([200, before]);
    expect(await errorOf(await giveUp(revision))).toEqual([409, "superseded", undefined]);
    expect((await edit("en")).status).toBe(200);
  });

  it("are left for the ones before, which the words going out name by their revision", async () => {
    const before = await read();
    expect(before.going.revision).toBeNull();
    const { going } = await passed();
    const answer = await goBack(going.revision);
    expect([answer.status, await messageOf(answer)]).toEqual([200, before]);
    expect(await errorOf(await goBack(going.revision))).toEqual([409, "superseded", undefined]);
  });

  it("are told as unreadable where a row of them cannot be read, refused a change, and given up", async () => {
    const before = await read();
    await edit("en");
    await env.DB.prepare("UPDATE message_wording_texts SET takes = '[9' WHERE language = 'hi'").run();
    const { standing, new: words, revision } = await read();
    expect([standing, words, (await standings()).get(DEMO)?.standing]).toEqual(["unreadable", null, "unreadable"]);
    expect(await errorOf(await edit("en"))).toEqual([409, "not_changeable", undefined]);
    expect(await errorOf(await approve(revision))).toEqual([409, "not_changeable", undefined]);
    expect(await messageOf(await giveUp(revision))).toEqual(before);
  });

  it("are neither in a locked flow, nor where no flow sends the message", async () => {
    const body = { revision: crypto.randomUUID() };
    for (const act of ["give-up", "go-back"]) {
      const locked = await errorOf(await write("POST", `login_code_v1/${act}`, body));
      const unsent = await errorOf(await write("POST", `stopped_v1/${act}`, body));
      expect([act, locked, unsent]).toEqual([act, [409, "not_changeable", undefined], [404, "not_found", undefined]]);
    }
  });
});
