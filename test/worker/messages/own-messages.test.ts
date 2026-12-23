// The messages ops write themselves for a flow (src/domain/messages/own-messages.ts), as they are saved: the kind says
// the category and the stop button, whatever is asked for; another kind lets the words of the one before go; a copy has
// versions of its own; and the app is told of none. Every name is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addOwnMessage,
  changeOwnMessage,
  copyMessage,
  ownMessage,
  ownWordsOf,
  type NewMessage,
} from "../../../src/domain/messages/own-messages.ts";
import { approveWording, setWording } from "../../../src/domain/messages/wording-edits.ts";
import { messageWords } from "../../../src/domain/messages/wordings.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";

const BOOK = "https://maneman.in/book";
const ASHA = { actor: { kind: "staff", id: "asha@team.test" } as const, requestId: "req-1", now: NOW };
const AT = { flow: "after", step: "thanks" };
const STOP = { en: "Stop these messages", hi: "ये मैसेज बंद करें" };

const promotional = (changes: Partial<NewMessage> = {}): NewMessage => ({
  name: "Pick another day",
  kind: "promotional",
  aboutVisit: false,
  words: {
    en: { text: "Hi {{1}}, sorry this day went.\nPick another: {{3}}", labels: ["Pick a day", STOP.en] },
    hi: { text: "नमस्ते {{1}}, यह दिन नहीं रहा।\nदूसरा दिन चुनें: {{3}}", labels: ["दिन चुनें", STOP.hi] },
  },
  ...changes,
});

async function added(message: NewMessage = promotional()): Promise<OwnMessageId> {
  const answer = await addOwnMessage(env.DB, message, BOOK, ASHA);
  if (answer.outcome !== "added") throw new Error(`${answer.language}: ${answer.why}`);
  return answer.id;
}
const passAll = (id: string) =>
  env.DB.prepare(
    "UPDATE message_wording_texts SET status = 'passed' WHERE wording_id IN (SELECT id FROM message_wordings WHERE message = ?1)",
  )
    .bind(id)
    .run();

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

describe("a message ops add", () => {
  it("waits to be approved, filed as its kind is, with the booking page's address in its words", async () => {
    const id = await added();
    const { going, next } = await messageWords(env.DB, id);
    expect(going).toEqual({ en: null, hi: null });
    expect(next?.texts.en).toMatchObject({ status: "draft", form: { category: "marketing", takes: [1] } });
    expect(next?.texts.en?.form.body).toBe(`Hi {{1}}, sorry this day went.\nPick another: ${BOOK}`);
    expect(next?.texts.hi?.form.buttons.map(({ kind }) => kind)).toEqual(["link", "stop"]);
  });

  it("is refused without the stop button its kind has, or with its label changed", async () => {
    const { hi } = promotional().words;
    const text = "Hi {{1}}, pick another day.";
    const withLabels = (labels: string[]) =>
      addOwnMessage(env.DB, promotional({ words: { en: { text, labels }, hi } }), BOOK, ASHA);
    for (const labels of [[], ["Pick a day"], ["Pick a day", "No more"]])
      expect(await withLabels(labels), labels.join()).toMatchObject({ outcome: "refused", why: "button_locked" });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_messages").first("n")).toBe(0);
  });

  it("says no visit's day where its flow is about none", async () => {
    const en = { text: "Hi {{1}}, see you on {{2}} then.", labels: [] };
    const words = { en, hi: null };
    const visit = { kind: "visit", words } as const;
    expect(await addOwnMessage(env.DB, promotional(visit), BOOK, ASHA)).toMatchObject({ why: "visit_day" });
    expect(await addOwnMessage(env.DB, promotional({ ...visit, aboutVisit: true }), BOOK, ASHA)).toMatchObject({
      outcome: "added",
    });
  });

  it("is approved once both languages are written with the same buttons", async () => {
    const { en, hi } = promotional().words;
    const id = await added(promotional({ words: { en, hi: { text: hi?.text ?? "", labels: [STOP.hi] } } }));
    const own = ownWordsOf(await ownMessage(env.DB, id), BOOK);
    const revision = async () => (await messageWords(env.DB, id)).next?.revision ?? "";
    const approve = async () =>
      (await approveWording(env.DB, { message: id, revision: await revision(), sentBy: AT }, ASHA)).outcome;
    expect(await approve()).toBe("buttons_differ");
    const given = { message: id, language: "hi", text: hi?.text ?? "", labels: hi?.labels ?? [], sentBy: AT } as const;
    expect(await setWording(env.DB, { ...given, revision: await revision(), ...(own && { own }) }, ASHA)).toEqual({
      outcome: "set",
    });
    expect(await approve()).toBe("approved");
  });
});

describe("a message given another kind", () => {
  it("has its passed words let go, and a new version filed as the new kind to approve", async () => {
    const id = await added();
    await passAll(id);
    expect((await messageWords(env.DB, id)).going.en?.category).toBe("marketing");
    const { revision = "" } = (await ownMessage(env.DB, id)) ?? {};
    const change = { id, name: "Pick another day", kind: "visit", revision } as const;
    expect(await changeOwnMessage(env.DB, change, ASHA)).toEqual({ outcome: "changed" });
    const { going, next } = await messageWords(env.DB, id);
    expect(going).toEqual({ en: null, hi: null });
    expect(next?.version).toBe(2);
    expect(next?.texts.en).toMatchObject({ status: "draft", form: { category: "utility" } });
    expect(next?.texts.en?.form.buttons.map(({ kind }) => kind)).toEqual(["link"]);
    // Made on the revision before: someone was first.
    expect(await changeOwnMessage(env.DB, change, ASHA)).toEqual({ outcome: "conflict" });
  });
});

describe("a copied message", () => {
  it("goes as the template passed until its own words change, which changes nothing of the first", async () => {
    const before = await messageWords(env.DB, "fit_nudge_v1");
    const copied = await copyMessage(env.DB, { from: "fit_nudge_v1", name: "The nudge (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    expect(await ownMessage(env.DB, copied.id)).toMatchObject({ kind: "promotional", copiedFrom: "fit_nudge_v1" });
    const { going, next } = await messageWords(env.DB, copied.id);
    const now = going.en ?? next?.texts.en?.form;
    expect(now?.body).toBe(before.going.en?.body);
    if (before.going.hi !== null) expect(going.en?.name).toBe(before.going.en?.name);
    expect(await messageWords(env.DB, "fit_nudge_v1")).toEqual(before);
  });

  it("of ops' own has an ID and a name of its own, and goes as the template the first was passed as", async () => {
    const first = await added();
    await env.DB.prepare("UPDATE message_wordings SET name = 'passed_as' WHERE message = ?1").bind(first).run();
    await passAll(first);
    const copied = await copyMessage(env.DB, { from: first, name: "Pick another day (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    expect(copied.id).not.toBe(first);
    expect(await ownMessage(env.DB, copied.id)).toMatchObject({ name: "Pick another day (copy)", copiedFrom: null });
    expect((await messageWords(env.DB, copied.id)).going.hi?.name).toBe("passed_as");
  });

  it("is none of a message no flow sends in its own time", async () => {
    expect(await copyMessage(env.DB, { from: "login_code_v1", name: "Code" }, ASHA)).toEqual({ outcome: "no_source" });
  });
});

describe("the app's alerts", () => {
  it("tell of a message of the code's, and never of one ops wrote, written at once or once it is due", async () => {
    await aPerson({ id: "p" });
    const write = (id: string, kind: string, state: string) =>
      env.DB.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES (?1, ?2, 'p', ?3, 'appointment', ?1, ?4, ?2)`,
      )
        .bind(id, NOW.toISOString(), kind, state)
        .run();
    for (const kind of ["flow_message", "visit_reminder"]) {
      await write(`${kind}-now`, kind, "queued");
      await write(`${kind}-due`, kind, "waiting");
    }
    await env.DB.prepare("UPDATE outbound_messages SET state = 'queued' WHERE state = 'waiting'").run();
    const { results } = await env.DB.prepare("SELECT subject_id FROM client_app_alerts ORDER BY subject_id").all();
    expect(results.map(({ subject_id: id }) => id)).toEqual(["visit_reminder-due", "visit_reminder-now"]);
  });
});
