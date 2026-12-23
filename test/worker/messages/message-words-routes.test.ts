// The console's API for a message's new words (src/routes/ops/message-words.ts;
// docs/decisions/0441-new-wording-goes-to-whatsapp.md), with MSG91 faked: what a reader is told in each state, and what
// each refusal says. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { fakeFetch, json, NOW } from "../basics.ts";
import { appFor, fakeDependencies, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";

const DEMO = "consultation_booked_v1";

interface Words {
  text: string;
  buttons: { label: string; locked: boolean }[];
}
interface New extends Words {
  status: string;
  reason: string | null;
  set: { by: string; at: string } | null;
}
interface Message {
  message: string;
  locked: boolean;
  standing: string | null;
  going: { en: Words | null; hi: Words | null };
  new: { en: New | null; hi: New | null } | null;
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
    text: `${words?.text ?? ""}\nSee you soon.`,
    labels: words?.buttons.map(({ label }) => label),
    revision: now.revision,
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
    await mark("hi", "refused");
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
    await mark("hi", "refused", "The body may not end in a variable");
    expect((await read()).new?.hi?.reason).toBe("The body may not end in a variable");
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

  it("and an approval are refused in a locked flow, and leave nothing behind", async () => {
    const given = { language: "en", text: "Hi", labels: [], revision: null };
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
    expect(await read()).toMatchObject({ submits: false, new: { en: { status: "approved" } } });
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
});
