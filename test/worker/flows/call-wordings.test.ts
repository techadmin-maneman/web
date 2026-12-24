// The words of a flow's call (src/domain/flows/call-wordings.ts), written and approved a version at a time, and what
// publishing a flow asks of the words ops wrote in it (src/domain/flows/publish-words.ts). All of it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callWordings, setCallWords } from "../../../src/domain/flows/call-wordings.ts";
import { approveCallWords } from "../../../src/domain/flows/call-words-in-flow.ts";
import { publishWordProblems } from "../../../src/domain/flows/publish-words.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { approveWording } from "../../../src/domain/messages/wording-edits.ts";
import { messageWords } from "../../../src/domain/messages/wordings.ts";
import { FlowDefinition, type CallWords } from "../../../src/policy/flows.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aboutTheirVisit, added, ASHA, beatenBy, passAll, promotional } from "../messages/own-message-fixtures.ts";

const FLOW = "after";
const AT = { flow: FLOW, step: "ring" };
const HI = "नमस्ते {{1}}, क्या अभी बात हो सकती है?";
const WORDS: CallWords = {
  script: { en: "Hello {{1}}, is now a good time?", hi: HI },
  asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
};
const saying = (en: string, hi = HI): CallWords => ({ ...WORDS, script: { en, hi } });

const set = async (words: CallWords, revision: string | null) =>
  (await setCallWords(env.DB, { ...AT, words, revision }, ASHA)).outcome;
const approve = async (revision: string) => (await approveCallWords(env.DB, { ...AT, revision }, ASHA)).outcome;
const stands = () => callWordings(env.DB, AT);
const newest = async () => {
  const { draft, approved } = await stands();
  return (draft ?? approved)?.revision ?? null;
};
const approved = async (words: CallWords = WORDS) => {
  expect(await set(words, await newest())).toBe("set");
  expect(await approve((await newest()) ?? "")).toBe("done");
};
const audited = async () =>
  (
    await env.DB.prepare("SELECT action FROM audit_log WHERE action LIKE 'call_words.%' ORDER BY at, rowid").all<{
      action: string;
    }>()
  ).results.map(({ action }) => action);

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

describe("the words of a call", () => {
  it("wait to be approved, both languages at once, and are then the flow's", async () => {
    expect(await stands()).toEqual({ approved: null, draft: null });
    expect(await set(WORDS, null)).toBe("set");
    expect(await stands()).toMatchObject({ approved: null, draft: { version: 1, words: WORDS, approved: null } });
    expect(await approve((await newest()) ?? "")).toBe("done");
    expect(await stands()).toMatchObject({
      approved: { version: 1, words: WORDS, approved: { by: ASHA.actor.id } },
      draft: null,
    });
    expect(await audited()).toEqual(["call_words.set", "call_words.approve"]);
  });

  it("are not approved before the Hindi is written, or where there are none new", async () => {
    await set(saying("Hello.", ""), null);
    expect(await approve((await newest()) ?? "")).toBe("language_missing");
    await set(WORDS, await newest());
    await approve((await newest()) ?? "");
    expect(await approve((await newest()) ?? "")).toBe("nothing");
  });

  it("once approved are never changed: new ones are the next version, beside them", async () => {
    await approved();
    expect(await set(saying("Hello, a word?"), await newest())).toBe("set");
    expect(await set(saying("Hello, two words?"), await newest())).toBe("set");
    expect(await stands()).toMatchObject({
      approved: { version: 1, words: WORDS },
      draft: { version: 2, words: { script: { en: "Hello, two words?" } } },
    });
  });

  it("back at the approved ones are no new ones", async () => {
    await approved();
    await set(saying("Hello, a word?"), await newest());
    expect(await set(WORDS, await newest())).toBe("set");
    expect(await stands()).toMatchObject({ approved: { version: 1 }, draft: null });
    expect(await audited()).toHaveLength(4);
  });

  it("that say the same are not written again", async () => {
    await set(WORDS, null);
    const revision = await newest();
    expect(await set(WORDS, revision)).toBe("set");
    expect(await newest()).toBe(revision);
    expect(await audited()).toHaveLength(1);
  });

  it("are refused where they may not be said", async () => {
    const answer = await setCallWords(env.DB, { ...AT, words: saying("A hair system?"), revision: null }, ASHA);
    expect(answer).toEqual({ outcome: "refused", why: { at: "en", why: "hair_system" } });
    expect(await stands()).toEqual({ approved: null, draft: null });
  });

  it("are kept or approved by the first of two people alone", async () => {
    expect((await Promise.all([set(WORDS, null), set(saying("Hello."), null)])).sort()).toEqual(["conflict", "set"]);
    const read = await newest();
    expect((await Promise.all([set(saying("One."), read), set(saying("Two."), read)])).sort()).toEqual([
      "conflict",
      "set",
    ]);
    expect(await approve(read ?? "")).toBe("conflict");
    expect(await set(saying("Three."), read)).toBe("conflict");
    const next = (await newest()) ?? "";
    expect((await Promise.all([approve(next), approve(next)])).filter((each) => each === "done")).toHaveLength(1);
    expect((await audited()).filter((action) => action === "call_words.approve")).toHaveLength(1);
  });

  it("are refused, and logged for no one, where someone's change comes between the look and the write", async () => {
    const written = (db: D1Database, words: CallWords, revision: string | null) =>
      setCallWords(db, { ...AT, words, revision }, ASHA);
    await set(WORDS, null);
    const read = (await newest()) ?? "";
    const other = beatenBy(() => set(saying("Hello, a word?"), read));
    expect(await approveCallWords(other, { ...AT, revision: read }, ASHA)).toEqual({ outcome: "conflict" });
    expect(await stands()).toMatchObject({ approved: null, draft: { words: { script: { en: "Hello, a word?" } } } });

    const draft = await newest();
    const approvedFirst = beatenBy(() => approve(draft ?? ""));
    expect(await written(approvedFirst, saying("Too late."), draft)).toEqual({ outcome: "conflict" });
    await set(saying("Two words?"), await newest());
    const second = (await newest()) ?? "";
    const backToFirst = beatenBy(() => approve(second));
    expect(await written(backToFirst, saying("Hello, a word?"), second)).toEqual({ outcome: "conflict" });
    expect(await stands()).toMatchObject({ approved: { words: { script: { en: "Two words?" } } }, draft: null });
    expect(await audited()).toEqual([
      ...["call_words.set", "call_words.set", "call_words.approve"],
      ...["call_words.set", "call_words.approve"],
    ]);
  });
});

describe("publishing a flow", () => {
  const flow = (steps: object[], ...events: string[]) =>
    FlowDefinition.parse({
      starts: (events.length === 0 ? ["visit_booked"] : events).map((event) => ({ event, often: "every_time" })),
      only_for: [],
      leaves: [],
      steps: [...steps, { id: "end", kind: "end", outcome: "done" }],
    });
  const ring = (words: CallWords = WORDS) => ({
    ...{ id: "ring", kind: "call", hours: { from: 10, to: 19 }, if_none: "end", next: "end" },
    ...words,
  });
  const note = (template: string) => ({
    ...{ id: "note", kind: "message", template, goes: "any_time", late: "any", next: "end" },
  });
  const problems = async (definition: FlowDefinition, of = FLOW) =>
    (await publishWordProblems(env.DB, of, definition)).map(({ problem }) => problem);
  /** Its words approved by ops, then passed by WhatsApp in both languages. */
  const pass = async (message: OwnMessageId) => {
    const { next } = await messageWords(env.DB, message);
    const sentBy = { flow: FLOW, step: "note" };
    if (next !== null) await approveWording(env.DB, { message, revision: next.revision, sentBy, flows: [] }, ASHA);
    await passAll(message);
  };
  const copied = async (from: string) => {
    const copy = await copyMessage(env.DB, { from, name: "A copy" }, ASHA);
    if (copy.outcome !== "copied") throw new Error(copy.outcome);
    await pass(copy.id);
    return copy.id;
  };

  /** Words approved after a message's first, by where WhatsApp stands on each language. */
  const since = (id: string, { said, takes, en, hi }: Record<"said" | "takes" | "en" | "hi", string>) => {
    const columns = "category, image_header, revision, approved_by, approved_at, created_at";
    return env.DB.batch([
      env.DB.prepare(
        `INSERT INTO message_wordings (id, message, version, name, ${columns})
         SELECT 'since', message, version + 1, 'since_w2', ${columns} FROM message_wordings WHERE message = ?1`,
      ).bind(id),
      env.DB.prepare(
        `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
         SELECT 'since', t.language, ?2, ?3, t.buttons, CASE t.language WHEN 'en' THEN ?4 ELSE ?5 END
         FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id WHERE w.message = ?1`,
      ).bind(id, said, takes, en, hi),
    ]);
  };

  it("takes a call only in words that were approved, for its own step of its own flow", async () => {
    const refused = [expect.stringContaining("no one has approved")];
    await set(WORDS, null);
    expect(await problems(flow([ring()]))).toEqual(refused);
    await approve((await newest()) ?? "");
    expect(await problems(flow([ring()]))).toEqual([]);
    expect(await problems(flow([ring()]), "fit")).toEqual(refused);
    expect(await problems(flow([{ ...ring(), id: "again" }]))).toEqual([expect.stringContaining("again has words")]);
    const next = saying("Hello, a word?");
    await set(next, await newest());
    expect(await problems(flow([ring()]))).toEqual([]);
    expect(await problems(flow([ring(next)]))).toEqual(refused);
    await approve((await newest()) ?? "");
    expect(await problems(flow([ring(next)]))).toEqual([]);
    expect(await problems(flow([ring()]))).toEqual([]);
  });

  it("takes a message only once WhatsApp has passed both languages", async () => {
    const id = await added();
    expect(await problems(flow([note(id)]))).toEqual([expect.stringContaining("not passed")]);
    await pass(id);
    expect(await problems(flow([note(id)]))).toEqual([]);
    expect(await problems(flow([note("own_0123456789abcdef01234567")]))).toEqual([
      expect.stringContaining("is not there"),
    ]);
  });

  it("refuses words filed under too low a consent, and promotional ones with no stop button", async () => {
    const [filed, unstopped] = [await added(aboutTheirVisit()), await added(promotional())];
    await pass(filed);
    await pass(unstopped);
    await env.DB.prepare("UPDATE message_wordings SET category = 'marketing' WHERE message = ?1").bind(filed).run();
    await env.DB.prepare(
      `UPDATE message_wording_texts SET buttons = '[]' WHERE language = 'hi'
         AND wording_id IN (SELECT id FROM message_wordings WHERE message = ?1)`,
    )
      .bind(unstopped)
      .run();
    expect(await problems(flow([note(filed)]))).toEqual([expect.stringContaining("too low a consent")]);
    expect(await problems(flow([note(unstopped)]))).toEqual([expect.stringContaining("no button to stop it")]);
  });

  it("refuses the visit's day in a flow about none", async () => {
    const id = await added(aboutTheirVisit());
    await pass(id);
    expect(await problems(flow([note(id)]))).toEqual([]);
    expect(await problems(flow([note(id)], "number_left"))).toEqual([expect.stringContaining("about none")]);
  });

  it("refuses, in a flow about none, a message whose words approved since say the visit's day, still with WhatsApp", async () => {
    const plain = { text: "Hi {{1}}, a line from the team at Mane Man.", labels: [] };
    const id = await added({ ...aboutTheirVisit(), words: { en: plain, hi: { text: HI, labels: [] } } });
    await pass(id);
    expect(await problems(flow([note(id)], "number_left"))).toEqual([]);
    await since(id, { said: "{{1}} {{2}}.", takes: "[1,2]", en: "with_whatsapp", hi: "with_whatsapp" });
    expect(await problems(flow([note(id)], "number_left"))).toEqual([expect.stringContaining("about none")]);
  });

  it.each([
    ["words that said it, once newer ones that do not are passed", "passed", "passed"],
    ["words that say it, approved since and refused by WhatsApp", "refused", "with_whatsapp"],
  ])("does not count, in a flow about none, %s", async (what, en, hi) => {
    const isBefore = what.startsWith("words that said");
    const plain = { text: "Hi {{1}}, a line from the team at Mane Man.", labels: [] };
    const words = isBefore ? {} : { words: { en: plain, hi: { text: HI, labels: [] } } };
    const id = await added({ ...aboutTheirVisit(), ...words });
    await pass(id);
    await since(id, {
      said: isBefore ? HI : HI.replace("{{1}}", "{{1}} {{2}}"),
      takes: isBefore ? "[1]" : "[1,2]",
      en,
      hi,
    });
    expect(await problems(flow([note(id)], "number_left"))).toEqual([]);
  });

  it("takes a copy's own second detail, which is not the visit's day", async () => {
    const copy = await copied("visit_reminder_v1");
    expect((await messageWords(env.DB, copy)).going.en?.takes).toContain(2);
    expect(await problems(flow([note(copy)], "visit_booked", "number_left"))).toEqual([]);
  });

  it("refuses a copy of a visit's message in a flow that starts from none", async () => {
    const [reminder, credits] = [await copied("visit_reminder_v1"), await copied("credits_expiring_v2")];
    expect(await problems(flow([note(reminder)]))).toEqual([]);
    expect(await problems(flow([note(reminder)], "number_left"))).toEqual([
      expect.stringContaining("is written from a visit"),
    ]);
    expect(await problems(flow([note(credits)], "credits_ending"))).not.toContainEqual(
      expect.stringContaining("is written from a visit"),
    );
  });
});
