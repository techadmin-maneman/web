// The words of ops' own messages taken to WhatsApp, and what it says of them after (src/domain/messages/
// wordings-at-whatsapp.ts), with MSG91 faked: the samples each is given, a copy going as the first's template and ending
// with it, and one filed as promotional that we asked as a visit's. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { approveWording, inParams, setWording } from "../../../src/domain/messages/wording-edits.ts";
import { endWording } from "../../../src/domain/messages/wording-gone.ts";
import { readAnswers, submitApproved, type AtWhatsApp } from "../../../src/domain/messages/wordings-at-whatsapp.ts";
import { messageWords } from "../../../src/domain/messages/wordings.ts";
import type { OwnMessageId, WordedMessage } from "../../../src/policy/own-messages.ts";
import { listUrl, SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { captureLogs, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { aboutTheirVisit, added, ASHA, passAll, promotional, standAll, STOP } from "./own-message-fixtures.ts";
import { log } from "./visit-messages-fixtures.ts";
import { changed } from "./wording-fixtures.ts";

const AT = { flow: "after", step: "thanks" };
const NUMBER = "919800000000";
const PASSED_AS = "pick_a_day_w1_abc";

interface Submitted {
  readonly template_name: string;
  readonly language: string;
  readonly category: string;
  readonly components: readonly { readonly type: string; readonly example?: { readonly body_text?: string[][] } }[];
}

/** MSG91 taking what it is sent, and holding `held`. */
function context(held: object[] = []) {
  const { fetch, calls } = fakeFetch({
    [SUBMIT_URL]: () => json({ hasError: false, status: "success" }),
    [listUrl(NUMBER)]: () => json({ hasError: false, data: held }),
  });
  const msg91 = { authKey: "key", integratedNumber: NUMBER, webhookToken: null, submitsWords: true };
  const at: AtWhatsApp = {
    ...{ db: env.DB, msg91, environment: "production", fetch, now: () => NOW, log },
    budget: createCallBudget(40),
  };
  return { at, sent: () => calls.map(({ body }) => JSON.parse(body) as Submitted) };
}

async function approve(id: OwnMessageId): Promise<void> {
  const revision = (await messageWords(env.DB, id)).next?.revision ?? "";
  const given = { message: id, revision, sentBy: AT, flows: [] };
  expect(await approveWording(env.DB, given, ASHA)).toEqual({ outcome: "approved" });
}

const samplesIn = ({ components }: Submitted) =>
  components.find(({ type }) => type.toUpperCase() === "BODY")?.example?.body_text?.[0];
const goingOf = async (id: WordedMessage) => (await messageWords(env.DB, id)).going;

/** A message of ops' own that WhatsApp passed as PASSED_AS, and a copy of it. */
async function passedAndCopied(): Promise<{ first: OwnMessageId; copy: OwnMessageId }> {
  const first = await added();
  await env.DB.prepare("UPDATE message_wordings SET name = ?2 WHERE message = ?1").bind(first, PASSED_AS).run();
  await passAll(first);
  const copied = await copyMessage(env.DB, { from: first, name: "Pick another day (copy)" }, ASHA);
  if (copied.outcome !== "copied") throw new Error(copied.outcome);
  expect((await goingOf(copied.id)).en?.name).toBe(PASSED_AS);
  return { first, copy: copied.id };
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

describe("the words of ops' own message", () => {
  it("go to WhatsApp once approved, as its kind is filed, with samples of the details they say", async () => {
    const id = await added(aboutTheirVisit());
    await approve(id);
    const { at, sent } = context();
    expect(await submitApproved(at)).toBe(2);
    expect(sent().map((each) => [each.language, each.category, samplesIn(each)])).toEqual([
      ["en", "UTILITY", ["Rohit", "Thu 24 Sep"]],
      ["hi", "UTILITY", ["Rohit", "गुरु 24 सितंबर"]],
    ]);
  });

  it("go as marketing where the message is promotional", async () => {
    await approve(await added(promotional()));
    const { at, sent } = context();
    await submitApproved(at);
    expect(sent().map(({ category }) => category)).toEqual(["MARKETING", "MARKETING"]);
  });

  it("never go out once WhatsApp files as promotional what ops called a visit's", async () => {
    const id = await added(aboutTheirVisit());
    await approve(id);
    await passAll(id);
    const name = (await goingOf(id)).en?.name;
    const languages = ["en", "hi"].map((language) => ({ language, status: "APPROVED" }));
    expect(await readAnswers(context([{ name, category: "MARKETING", languages }]).at)).toBe(2);
    const { going, next } = await messageWords(env.DB, id);
    expect(going).toEqual({ en: null, hi: null });
    expect(next?.texts.en?.status).toBe("promotional");
  });
});

describe("a copy's words", () => {
  it("are given the samples of the code's message they were copied from", async () => {
    const copied = await copyMessage(env.DB, { from: "credits_expiring_v2", name: "Credits (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    const { id } = copied;
    await standAll(id, "draft");
    for (const language of ["en", "hi"] as const) {
      const { going, goingRevision, next } = await messageWords(env.DB, id);
      const form = next?.texts[language]?.form ?? next?.texts.en?.form ?? going.en;
      if (form === null) throw new Error("no words");
      const labels = form.buttons.map((button) => {
        if (button.kind === "stop") return STOP[language];
        return "label" in button ? button.label : "";
      });
      const given = { message: id, language, text: changed(inParams(form), language), labels, sentBy: AT };
      expect(await setWording(env.DB, { ...given, goingRevision, revision: next?.revision ?? null }, ASHA)).toEqual({
        outcome: "set",
      });
    }
    await approve(id);
    const { at, sent } = context();
    await submitApproved(at);
    expect(sent().map(samplesIn)[0]).toEqual(["Rohit", "2 service visits", "31 Dec 2026"]);
  });

  it("end with the template they went as, once WhatsApp refuses it", async () => {
    const { first, copy } = await passedAndCopied();
    const languages = ["en", "hi"].map((language) => ({ language, status: "PAUSED" }));
    expect(await readAnswers(context([{ name: PASSED_AS, category: "MARKETING", languages }]).at)).toBe(4);
    for (const id of [first, copy]) expect(await goingOf(id)).toEqual({ en: null, hi: null });
  });

  it("end with it, once a send is told it is gone", async () => {
    const { first, copy } = await passedAndCopied();
    await endWording(env.DB, { name: PASSED_AS, language: "en", reason: "DELETED" });
    for (const id of [first, copy]) expect(await goingOf(id)).toEqual({ en: null, hi: null });
  });
});
