// New words for a flow's message (docs/decisions/0441-new-wording-goes-to-whatsapp.md): each version begun from the
// words going out, checked, approved once for both languages, and never changed by two people at once. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { SUBMITTED_TEMPLATES } from "../../../src/config/approved-templates.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import {
  approveWording,
  inParams,
  messageWords,
  setWording,
  wordingsOf,
  type WordsGiven,
} from "../../../src/domain/messages/wordings.ts";
import { wordRefusal } from "../../../src/policy/word-checks.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const NUDGE: TemplateName = "fit_nudge_v1";
const by = (id: string) => ({ actor: { kind: "staff", id } as const, requestId: "req-1", now: NOW });
const ASHA = by("asha@team.test");
const VIKRAM = by("vikram@team.test");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

/** The words a message has in a language, the next ones where there are any, as an edit of them would give them. */
async function wordsIn(message: TemplateName, language: ChatLanguage): Promise<WordsGiven> {
  const { going, next } = await messageWords(env.DB, message);
  const form = next?.texts[language]?.form ?? going[language] ?? going.en;
  if (form === null) throw new Error(`${message} has no words`);
  const labels = form.buttons.map((button) => ("label" in button ? button.label : ""));
  return { message, language, text: inParams(form), labels, revision: next?.revision ?? null };
}

async function edit(message: TemplateName, language: ChatLanguage, changes: Partial<WordsGiven> = {}, who = ASHA) {
  const words = await wordsIn(message, language);
  return setWording(env.DB, { ...words, text: `${words.text}\nSee you soon.`, ...changes }, who);
}

async function approve(message: TemplateName, who = ASHA) {
  const { next } = await messageWords(env.DB, message);
  return approveWording(env.DB, { message, revision: next?.revision ?? "none" }, who);
}

const audits = async (): Promise<string[]> =>
  (await env.DB.prepare("SELECT action FROM audit_log ORDER BY rowid").all<{ action: string }>()).results.map(
    ({ action }) => action,
  );

const markText = (language: ChatLanguage, status: string) =>
  env.DB.prepare("UPDATE message_wording_texts SET status = ?1 WHERE language = ?2").bind(status, language).run();

describe("an edit", () => {
  it("begins the next version from the words going out, and leaves those going", async () => {
    const before = await messageWords(env.DB, DEMO);
    expect(await edit(DEMO, "hi", {}, VIKRAM)).toEqual({ outcome: "set" });
    const { going, next } = await messageWords(env.DB, DEMO);
    expect(going).toEqual(before.going);
    expect(next?.version).toBe(1);
    expect(next?.texts.hi).toMatchObject({ status: "draft", set: { by: "vikram@team.test", at: NOW.toISOString() } });
    expect(next?.texts.en).toMatchObject({ status: "draft", set: null });
    expect(next?.texts.en?.form.body).toBe(going.en?.body);
    expect(await audits()).toEqual(["message_words.set"]);
  });

  it("goes into the draft there is, each language with who gave it", async () => {
    await edit(DEMO, "en");
    await edit(DEMO, "hi", {}, VIKRAM);
    const versions = await wordingsOf(env.DB, DEMO);
    expect(versions).toHaveLength(1);
    expect(versions[0]?.texts.en?.set?.by).toBe("asha@team.test");
    expect(versions[0]?.texts.hi?.set?.by).toBe("vikram@team.test");
  });

  it("back to the words going out leaves no new ones", async () => {
    const { text } = await wordsIn(DEMO, "en");
    await edit(DEMO, "en");
    expect(await edit(DEMO, "en", { text })).toEqual({ outcome: "set" });
    expect(await wordingsOf(env.DB, DEMO)).toEqual([]);
  });

  it("numbers its variables for WhatsApp in the order the new text has them", async () => {
    const { text } = await wordsIn(DEMO, "en");
    const [first = "", ...rest] = text.split("\n");
    const params = [...rest.join("\n").matchAll(/\{\{\d+\}\}/g)].map(([param]) => param).reverse();
    expect(await edit(DEMO, "en", { text: `${first}\nIt is ${params.join(", ")} for you.` })).toEqual({
      outcome: "set",
    });
    const form = (await wordingsOf(env.DB, DEMO))[0]?.texts.en?.form;
    expect(form?.body).not.toBe(undefined);
    expect([...(form?.body ?? "").matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1]))).toEqual(
      form?.takes.map((_, index) => index + 1),
    );
    expect(form === undefined ? "" : inParams(form)).toBe(`${first}\nIt is ${params.join(", ")} for you.`);
  });

  it.each([
    ["empty", { text: " " }],
    ["holes", { text: "Hello there.\nSee you soon." }],
    ["length", { text: `Hi {{1}},\n${"a".repeat(550)}` }],
    ["button_locked", { labels: ["Book now"] }],
    ["button_locked", { labels: [] }],
  ] as const)("is refused for %s", async (outcome, changes) => {
    expect(await edit(NUDGE, "en", changes)).toEqual({ outcome });
    expect(await wordingsOf(env.DB, NUDGE)).toEqual([]);
    expect(await audits()).toEqual([]);
  });

  it("is refused for a price or a count of visits typed in a button's label", async () => {
    const { labels } = await wordsIn(DEMO, "en");
    const labelled = (said: string) => edit(DEMO, "en", { labels: labels.map(() => said) });
    expect(await labelled("Pay Rs. 500 now")).toEqual({ outcome: "price" });
    expect(await labelled("Get 3 visits")).toEqual({ outcome: "visits" });
    expect(await labelled("See it")).toEqual({ outcome: "set" });
  });

  it("is refused while WhatsApp has the words, and begins the next version from them once it refuses", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    for (const status of ["approved", "asked", "with_whatsapp"]) {
      await markText("en", status);
      expect(await edit(DEMO, "en")).toEqual({ outcome: "with_whatsapp" });
    }
    await markText("en", "refused");
    expect(await edit(DEMO, "en", {}, VIKRAM)).toEqual({ outcome: "set" });
    const [next, last] = await wordingsOf(env.DB, DEMO);
    expect([next?.version, last?.version]).toEqual([2, 1]);
    expect(next?.texts.en?.form.body).toContain("See you soon.\nSee you soon.");
    expect(next?.texts.en?.form.name).toBe(DEMO);
  });

  it("by two people at once is taken from one, first words and later ones", async () => {
    for (const text of ["Bye.", "Bye for now."]) {
      const words = await wordsIn(DEMO, "en");
      const both = await Promise.all(
        [ASHA, VIKRAM].map((who) => setWording(env.DB, { ...words, text: `${words.text}\n${text}` }, who)),
      );
      expect(both.map(({ outcome }) => outcome).sort()).toEqual(["conflict", "set"]);
    }
    expect(await wordingsOf(env.DB, DEMO)).toHaveLength(1);
    expect(await audits()).toHaveLength(2);
  });
});

describe("the approval", () => {
  it("covers both languages at once, under a name of their own", async () => {
    await edit(DEMO, "en");
    expect(await approve(DEMO)).toEqual({ outcome: "approved" });
    const [wording] = await wordingsOf(env.DB, DEMO);
    expect([wording?.texts.en?.status, wording?.texts.hi?.status]).toEqual(["approved", "approved"]);
    expect(wording?.texts.en?.form.name).toMatch(/^consultation_booked_v1_w1_[0-9a-f]{12}$/);
    expect(wording?.texts.hi?.form.name).toBe(wording?.texts.en?.form.name);
  });

  it("by two people at once is one approval", async () => {
    await edit(DEMO, "en");
    const { next } = await messageWords(env.DB, DEMO);
    const given = { message: DEMO, revision: next?.revision ?? "" };
    const both = await Promise.all([ASHA, VIKRAM].map((who) => approveWording(env.DB, given, who)));
    expect(both.map(({ outcome }) => outcome).sort()).toEqual(["approved", "conflict"]);
    expect(await audits()).toEqual(["message_words.set", "message_words.approve"]);
  });

  it("is refused of words since changed, of none, and of a message with no Hindi", async () => {
    expect(await approve(DEMO)).toEqual({ outcome: "nothing_new" });
    await edit(DEMO, "en");
    const { next } = await messageWords(env.DB, DEMO);
    await edit(DEMO, "hi", {}, VIKRAM);
    const stale = { message: DEMO, revision: next?.revision ?? "" };
    expect(await approveWording(env.DB, stale, ASHA)).toEqual({ outcome: "conflict" });
    await env.DB.prepare("DELETE FROM message_wording_texts WHERE language = 'hi'").run();
    expect(await approve(DEMO)).toEqual({ outcome: "language_missing" });
  });
});

it("holds a Hindi first line to say nothing of the visit, as each of the code's does", () => {
  const first = (body: string): string => body.split("\n")[0] ?? "";
  for (const line of ["आपकी फिटिंग कल है।", "आपका फ\u093Cिट कल है।", "आपका \u095Eिट कल है।"])
    expect(wordRefusal(line, "नमस्ते।", "message", 550)).toBe("first_line");
  for (const { body, name } of SUBMITTED_TEMPLATES.hi.filter(({ category }) => category !== "authentication")) {
    expect([name, wordRefusal(first(body), first(body), "message")]).not.toEqual([name, "first_line"]);
  }
});

it("holds Hindi words to no typed price or count of visits, and lets a day through", () => {
  const refusal = (said: string) => wordRefusal(`नमस्ते।\n${said}`, "नमस्ते।", "message", 550);
  for (const price of ["रु. 500 दें।", "500 रुपये दें।", "₹500 दें।"]) expect(refusal(price)).toBe("price");
  for (const visits of ["3 विज\u093Cिट मुफ्त।", "3 सर्विस विजिट मुफ्त।"]) expect(refusal(visits)).toBe("visits");
  expect(refusal("गुरु 24 सितंबर को मिलेंगे।")).toBeNull();
});
