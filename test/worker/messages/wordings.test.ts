// New words for a flow's message (docs/decisions/0442-new-wording-goes-to-whatsapp.md): each version begun from the
// words going out, checked, approved once for both languages, and never changed by two people at once. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hindiButtons, SUBMITTED_TEMPLATES } from "../../../src/config/approved-templates.ts";
import { HINDI_BUTTONS } from "../../../src/config/hindi-templates.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { approveWording, inParams, setWording, type WordsGiven } from "../../../src/domain/messages/wording-edits.ts";
import { messageWords, wordingsOf, wordingStandings } from "../../../src/domain/messages/wordings.ts";
import { wordRefusal } from "../../../src/policy/word-checks.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { changed } from "./wording-fixtures.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const NUDGE: TemplateName = "fit_nudge_v1";
/** Where the flows send it from, which the log keeps. */
const AT = { flow: "booking", step: "demo_booked" };
const by = (id: string) => ({ actor: { kind: "staff", id } as const, requestId: "req-1", now: NOW });
const ASHA = by("asha@team.test");
const VIKRAM = by("vikram@team.test");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

/** The words a message has in a language, the next ones where there are any, as an edit of them would give them. */
async function wordsIn(message: TemplateName, language: ChatLanguage): Promise<WordsGiven> {
  const { going, goingRevision, next } = await messageWords(env.DB, message);
  const form = next?.texts[language]?.form ?? going[language] ?? going.en;
  if (form === null) throw new Error(`${message} has no words`);
  const labels = form.buttons.map((button) => ("label" in button ? button.label : ""));
  const revision = next?.revision ?? null;
  return { message, language, text: inParams(form), labels, revision, goingRevision, sentBy: AT };
}

async function edit(message: TemplateName, language: ChatLanguage, changes: Partial<WordsGiven> = {}, who = ASHA) {
  const words = await wordsIn(message, language);
  return setWording(env.DB, { ...words, text: changed(words.text, language), ...changes }, who);
}

async function approve(message: TemplateName, who = ASHA) {
  const { next } = await messageWords(env.DB, message);
  return approveWording(env.DB, { message, revision: next?.revision ?? "none", sentBy: AT, flows: [] }, who);
}

/** A language put back to the words clients get. */
async function putBack(message: TemplateName, language: ChatLanguage, who = ASHA) {
  const { going } = await messageWords(env.DB, message);
  const form = going[language];
  if (form === null) throw new Error(`${message} has no words going out`);
  const labels = form.buttons.map((button) => ("label" in button ? button.label : ""));
  return setWording(env.DB, { ...(await wordsIn(message, language)), text: inParams(form), labels }, who);
}

/** Whether a message has no new words, in its own answer and in the list's. */
async function hasNoneNew(message: TemplateName): Promise<boolean> {
  const { next } = await messageWords(env.DB, message);
  return next === null && !(await wordingStandings(env.DB)).has(message);
}

const audits = async (): Promise<string[]> =>
  (await env.DB.prepare("SELECT action FROM audit_log ORDER BY rowid").all<{ action: string }>()).results.map(
    ({ action }) => action,
  );

const markText = (language: ChatLanguage, status: string) =>
  env.DB.prepare("UPDATE message_wording_texts SET status = ?1 WHERE language = ?2").bind(status, language).run();

/** The database where the English is claimed for WhatsApp just before a write that changes the words. */
const claimedMeanwhile = (): D1Database =>
  new Proxy(env.DB, {
    get(db, key) {
      if (key === "prepare") return db.prepare.bind(db);
      return async (statements: D1PreparedStatement[]) => {
        if (statements.length > 2) await markText("en", "asked");
        return db.batch(statements);
      };
    },
  });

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

  it("back to the words going out leaves no new ones, and the next have a number of their own", async () => {
    await edit(DEMO, "en");
    expect(await putBack(DEMO, "en")).toEqual({ outcome: "set" });
    expect(await hasNoneNew(DEMO)).toBe(true);
    expect(await audits()).toEqual(["message_words.set", "message_words.set"]);
    await edit(DEMO, "en");
    expect((await messageWords(env.DB, DEMO)).next?.version).toBe(2);
  });

  it("back to the words going out in both languages, once WhatsApp refused them, leaves no new ones", async () => {
    await edit(DEMO, "en");
    await edit(DEMO, "hi");
    await approve(DEMO);
    await markText("en", "refused");
    await putBack(DEMO, "en");
    await putBack(DEMO, "hi");
    expect(await hasNoneNew(DEMO)).toBe(true);
  });

  it("back to the words going out drops a draft begun from refused words, and those with it", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    await markText("en", "refused");
    await edit(DEMO, "en");
    expect((await messageWords(env.DB, DEMO)).next?.version).toBe(2);
    await putBack(DEMO, "en");
    expect(await hasNoneNew(DEMO)).toBe(true);
  });

  it("back to the words going out lets approved ones go, which are then never sent", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    await putBack(DEMO, "en");
    expect((await wordingsOf(env.DB, DEMO))[0]?.isLetGo).toBe(true);
  });

  it("keeps words clients once got, though they are let go", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    await markText("hi", "passed");
    await markText("en", "refused");
    const at = NOW.toISOString();
    await env.DB.prepare("UPDATE message_wordings SET went_out_at = ?1").bind(at).run();
    await putBack(DEMO, "en");
    expect(await hasNoneNew(DEMO)).toBe(true);
    expect(await wordingsOf(env.DB, DEMO)).toMatchObject([
      { version: 1, wentOutAt: at, texts: { en: { status: "refused" }, hi: { status: "passed" } } },
    ]);
  });

  it("drops a first Hindi text saved empty, and the new words with it where the English is the one going out", async () => {
    const labels = hindiButtons((await messageWords(env.DB, NUDGE)).going.en?.buttons ?? []).map((button) =>
      "label" in button ? button.label : "",
    );
    const none = { text: " ", labels: [] };
    expect(await edit(NUDGE, "hi", none)).toEqual({ outcome: "empty" });
    await edit(NUDGE, "hi", { labels });
    expect(await edit(NUDGE, "hi", none)).toEqual({ outcome: "set" });
    expect(await hasNoneNew(NUDGE)).toBe(true);

    await edit(NUDGE, "en");
    await edit(NUDGE, "hi", { labels });
    expect(await edit(NUDGE, "hi", none)).toEqual({ outcome: "set" });
    const { next } = await messageWords(env.DB, NUDGE);
    expect([next?.texts.en?.set?.by, next?.texts.hi]).toEqual(["asha@team.test", undefined]);

    await edit(NUDGE, "hi", { labels });
    await approve(NUDGE);
    await markText("hi", "refused");
    expect(await edit(NUDGE, "hi", none)).toEqual({ outcome: "set" });
    const after = await messageWords(env.DB, NUDGE);
    expect([after.next?.version, Object.keys(after.next?.texts ?? {})]).toEqual([3, ["en"]]);
    expect(await edit(DEMO, "hi", none)).toEqual({ outcome: "empty" });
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
    ["conflict", { goingRevision: "others" }],
  ] as const)("is refused for %s", async (outcome, changes) => {
    expect(await edit(NUDGE, "en", changes)).toEqual({ outcome });
    expect(await wordingsOf(env.DB, NUDGE)).toEqual([]);
    expect(await audits()).toEqual([]);
  });

  it("is refused for a price or a count of visits typed in a button's label", async () => {
    const { labels } = await wordsIn(DEMO, "en");
    const labelled = (said: string) => edit(DEMO, "en", { labels: labels.map(() => said) });
    expect(await labelled("Pay Rs. 500 now")).toEqual({ outcome: "button_price" });
    expect(await labelled("Get 3 visits")).toEqual({ outcome: "button_visits" });
    expect(await labelled("See it")).toEqual({ outcome: "set" });
  });

  it("is refused for a web address the words going out do not have, in the text or in a label", async () => {
    const { text, labels } = await wordsIn(DEMO, "en");
    for (const link of [
      "https://example.test/a",
      "www.example.test",
      "example.co.in",
      "wa.me/919800000000",
      "a@example.test",
    ])
      expect([link, await edit(DEMO, "en", { text: `${text}\nSee ${link} today.` })]).toEqual([
        link,
        { outcome: "link" },
      ]);
    const labelled = labels.map(() => "See example.test");
    expect(await edit(DEMO, "en", { labels: labelled })).toEqual({ outcome: "button_link" });
    expect(await edit(DEMO, "en", { text: `${text}\nWe come at 6 p.m. today, e.g. by car.` })).toEqual({
      outcome: "set",
    });
  });

  it.each([
    ["en", "price", "It costs Rs  500."],
    ["en", "price", "Just Re. 1 today."],
    ["en", "hair_system", "Your hair system is ready."],
    ["hi", "hair_system", "आपका हेयर सिस्टम तैयार है।"],
    ["en", "link", "Pay to asha@okexample."],
    ["en", "link", "Call 98100 00001."],
    ["hi", "link", "+९१ ९८१००-००००१ पर बात करें।"],
    ["en", "link", "See {{1}}.com today."],
    ["en", "language", "फिर मिलेंगे।"],
    ["hi", "language", "We will see you soon."],
  ] as const)("is refused in %s for %s: %s", async (language, outcome, said) => {
    const { text } = await wordsIn(DEMO, language);
    const first = text.split("\n")[0] ?? "";
    const rest = text.split("\n").slice(1).join("\n");
    // Its details stay the ones it had: one said again in the line takes the place of its first saying.
    const line = said.includes("{{1}}") ? said.replace("{{1}}", /\{\{\d+\}\}/.exec(rest)?.[0] ?? "") : said;
    const kept = line === said ? rest : rest.replace(/\{\{\d+\}\}/, "");
    expect(await edit(DEMO, language, { text: `${first}\n${line}\n${kept}` })).toEqual({ outcome });
  });

  it("is refused for a label that is not in its language", async () => {
    const labels = (await wordsIn(DEMO, "en")).labels.map(() => "फिर देखें");
    expect(await edit(DEMO, "en", { labels })).toEqual({ outcome: "button_language" });
    expect(await edit(DEMO, "hi", { labels: labels.map(() => "See it") })).toEqual({ outcome: "button_language" });
    expect(await edit(DEMO, "hi", { labels })).toEqual({ outcome: "set" });
  });

  it("may say Mane Man, a figure and a short English word in the Hindi", async () => {
    const { text } = await wordsIn(DEMO, "hi");
    expect(await edit(DEMO, "hi", { text: `${text}\nMane Man app में 10 मिनट लगेंगे।` })).toEqual({ outcome: "set" });
  });

  it("is refused while WhatsApp has the words, and begins the next version from them once it refuses", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    for (const status of ["asked", "with_whatsapp"]) {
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

  it("takes back an approval of words WhatsApp was never sent, and the next has a name of its own", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    const first = (await wordingsOf(env.DB, DEMO))[0]?.texts.en?.form.name;
    expect(await edit(DEMO, "hi", {}, VIKRAM)).toEqual({ outcome: "set" });
    const versions = await wordingsOf(env.DB, DEMO);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ approved: null, texts: { en: { status: "draft" }, hi: { status: "draft" } } });
    expect(await approve(DEMO, VIKRAM)).toEqual({ outcome: "approved" });
    const [again] = await wordingsOf(env.DB, DEMO);
    expect(again?.approved).toEqual({ by: "vikram@team.test", at: NOW.toISOString() });
    expect(again?.texts.en?.form.name).not.toBe(first);
  });

  it("loses to the words going to WhatsApp as it is written, and leaves them whole", async () => {
    const before = await wordsIn(DEMO, "en");
    await edit(DEMO, "en");
    await approve(DEMO);
    const words = await wordsIn(DEMO, "en");
    const db = claimedMeanwhile();
    const another = { ...words, text: `${words.text}\nBye.` };
    expect(await setWording(db, another, VIKRAM)).toEqual({ outcome: "conflict" });
    await markText("en", "approved");
    expect(await setWording(db, { ...words, text: before.text }, VIKRAM)).toEqual({ outcome: "conflict" });
    const [kept] = await wordingsOf(env.DB, DEMO);
    expect(kept?.texts.en).toMatchObject({ status: "asked", set: { by: "asha@team.test" } });
    expect(kept?.texts.hi?.status).toBe("approved");
    expect(await audits()).toEqual(["message_words.set", "message_words.approve"]);
  });

  it("of the same words begins the next version where the last ended, by who first gave them", async () => {
    await edit(DEMO, "en");
    await approve(DEMO);
    await markText("en", "refused");
    const { text } = await wordsIn(DEMO, "en");
    expect(await edit(DEMO, "en", { text }, VIKRAM)).toEqual({ outcome: "set" });
    const [next] = await wordingsOf(env.DB, DEMO);
    expect(next).toMatchObject({ version: 2, texts: { en: { status: "draft", set: { by: "asha@team.test" } } } });
    expect(await approve(DEMO)).toEqual({ outcome: "approved" });
  });

  it("back to the words going out in one language says nobody gave that one", async () => {
    const { text } = await wordsIn(DEMO, "en");
    await edit(DEMO, "en");
    await edit(DEMO, "hi");
    await edit(DEMO, "en", { text }, VIKRAM);
    const [draft] = await wordingsOf(env.DB, DEMO);
    expect([draft?.texts.en?.set, draft?.texts.hi?.set?.by]).toEqual([null, "asha@team.test"]);
  });

  it("of a first Hindi text has the Hindi labels of the buttons nobody may change", async () => {
    const { going } = await messageWords(env.DB, NUDGE);
    expect(going.hi).toBeNull();
    expect(await edit(NUDGE, "hi")).toEqual({ outcome: "button_locked" });
    const labels = hindiButtons(going.en?.buttons ?? []).map((button) => ("label" in button ? button.label : ""));
    expect(labels).toContain(HINDI_BUTTONS.stop);
    expect(await edit(NUDGE, "hi", { labels })).toEqual({ outcome: "set" });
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
    const given = { message: DEMO, revision: next?.revision ?? "", sentBy: AT, flows: [] };
    const both = await Promise.all([ASHA, VIKRAM].map((who) => approveWording(env.DB, given, who)));
    expect(both.map(({ outcome }) => outcome).sort()).toEqual(["approved", "conflict"]);
    expect(await audits()).toEqual(["message_words.set", "message_words.approve"]);
    // And again, once those never reached WhatsApp.
    await env.DB.prepare("UPDATE message_wording_texts SET status = 'refused', reason = 'NOT_RECEIVED'").run();
    const lost = { ...given, revision: (await messageWords(env.DB, DEMO)).next?.revision ?? "" };
    const again = await Promise.all([ASHA, VIKRAM].map((who) => approveWording(env.DB, lost, who)));
    expect(again.map(({ outcome }) => outcome).sort()).toEqual(["approved", "conflict"]);
    expect(await audits()).toEqual(["message_words.set", "message_words.approve", "message_words.approve"]);
    expect(await wordingsOf(env.DB, DEMO)).toHaveLength(2);
  });

  it("is refused of words since changed, of none, and of a message with no Hindi", async () => {
    expect(await approve(DEMO)).toEqual({ outcome: "nothing_new" });
    await edit(DEMO, "en");
    const { next } = await messageWords(env.DB, DEMO);
    await edit(DEMO, "hi", {}, VIKRAM);
    const stale = { message: DEMO, revision: next?.revision ?? "", sentBy: AT, flows: [] };
    expect(await approveWording(env.DB, stale, ASHA)).toEqual({ outcome: "conflict" });
    await env.DB.prepare("DELETE FROM message_wording_texts WHERE language = 'hi'").run();
    expect(await approve(DEMO)).toEqual({ outcome: "language_missing" });
  });
});

it("holds a Hindi first line to say nothing of the visit, as each of the code's does", () => {
  const first = (body: string): string => body.split("\n")[0] ?? "";
  for (const line of [
    "आपकी फिटिंग कल है।",
    "आपका फ\u093Cिट कल है।",
    "आपका \u095Eिट कल है।",
    "आपका पैच तैयार है।",
    "आपकी विग तैयार है।",
    "Your patch is ready.",
    "Your wig is ready.",
  ])
    expect([line, wordRefusal(line, "नमस्ते।", "message", 550)]).toEqual([line, "first_line"]);
  expect(wordRefusal("Your kit is dispatched.", "Hello.", "message", 550)).toBeNull();
  for (const { body, name } of SUBMITTED_TEMPLATES.hi.filter(({ category }) => category !== "authentication")) {
    expect([name, wordRefusal(first(body), first(body), "message")]).not.toEqual([name, "first_line"]);
  }
});

it("holds Hindi words to no typed price or count of visits, and lets a day through", () => {
  const refusal = (said: string) => wordRefusal(`नमस्ते।\n${said}`, "नमस्ते।", "message", 550);
  for (const price of ["रु. 500 दें।", "500 रुपये दें।", "₹500 दें।", "५०० रुपये दें।", "₹५०० दें।"])
    expect([price, refusal(price)]).toEqual([price, "price"]);
  for (const visits of ["3 विज\u093Cिट मुफ्त।", "3 सर्विस विजिट मुफ्त।", "३ विजिट मुफ्त।"])
    expect([visits, refusal(visits)]).toEqual([visits, "visits"]);
  expect(refusal("गुरु 24 सितंबर को मिलेंगे।")).toBeNull();
});
