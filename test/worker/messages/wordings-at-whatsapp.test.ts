// New words taken to WhatsApp and its answers read back (docs/decisions/0442-new-wording-goes-to-whatsapp.md), with
// MSG91 faked: the old words go until both languages pass, each language is sent once, and an answer twice, late, out
// of order or never puts no words in front of a client that WhatsApp has not passed. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { readAnswers, submitApproved, type AtWhatsApp } from "../../../src/domain/messages/wordings-at-whatsapp.ts";
import { approveWording, inParams, setWording } from "../../../src/domain/messages/wording-edits.ts";
import { messageWords, NOT_RECEIVED } from "../../../src/domain/messages/wordings.ts";
import { listUrl, SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { FLOW_JOBS } from "../../../src/scheduled/flow-jobs.ts";
import { captureLogs, fakeDependencies, fakeFetch, json, LOCAL_CONFIG, markDatabase, NOW } from "../basics.ts";
import { log } from "./visit-messages-fixtures.ts";
import { changed, ENDING, words } from "./wording-fixtures.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const AT = { flow: "booking", step: "demo_booked" };
const NUMBER = "919800000000";
const ASHA = { actor: { kind: "staff", id: "asha@team.test" } as const, requestId: "req-1", now: NOW };
const MINUTE = 60_000;
const later = (minutes: number): Date => new Date(NOW.getTime() + minutes * MINUTE);

type Stands = { readonly status: string; readonly reason?: string };
interface Msg91 {
  /** MSG91's answer to a submission. */
  submit: () => Response;
  /** Its answer in place of the list, where it gives none. */
  list?: () => Response;
  /** Where each language stands in its list; a language left out is not in it. */
  holds: Partial<Record<ChatLanguage, Stands>>;
  category: string | null;
}

let msg91: Msg91;
let logs: ReturnType<typeof captureLogs>;
/** What the log says of answers that settle nothing, by language. */
const unclear = () =>
  logs
    .lines()
    .filter(({ event }) => event === "message_words_unclear")
    .map(({ level, language, status, category }) => [level, language, status, category]);
beforeEach(async () => {
  await markDatabase();
  logs = captureLogs();
  msg91 = { submit: () => json({ hasError: false, status: "success" }), holds: {}, category: "UTILITY" };
});

const nameNow = async (): Promise<string> =>
  (await env.DB.prepare("SELECT name FROM message_wordings WHERE message = ?1 ORDER BY version DESC")
    .bind(DEMO)
    .first<string>("name")) ?? "";

/** MSG91 as `msg91` has it, each call's words kept. */
function context(changes: Partial<AtWhatsApp> = {}, submitsWords = true) {
  const { fetch, calls } = fakeFetch({
    [SUBMIT_URL]: () => msg91.submit(),
    [listUrl(NUMBER)]: async () => {
      if (msg91.list !== undefined) return msg91.list();
      const languages = Object.entries(msg91.holds).map(([language, stands]) => ({ language, ...stands }));
      return json({
        hasError: false,
        data: [{ name: await nameNow(), category: msg91.category ?? undefined, languages }],
      });
    },
  });
  const settings = { authKey: "key", integratedNumber: NUMBER, webhookToken: null, submitsWords };
  const production = { db: env.DB, msg91: settings, environment: "production", fetch, now: () => NOW, log } as const;
  const at: AtWhatsApp = { ...production, budget: createCallBudget(40), ...changes };
  return { at, calls };
}

/** The demo's message given new words in both languages, and approved by us. */
async function approved(): Promise<void> {
  for (const language of ["en", "hi"] as const) {
    const { going, goingRevision, next } = await messageWords(env.DB, DEMO);
    const form = next?.texts[language]?.form ?? going[language];
    if (form === null) throw new Error("no words");
    const labels = form.buttons.map((button) => ("label" in button ? button.label : ""));
    const text = changed(inParams(form), language);
    await setWording(
      env.DB,
      { message: DEMO, language, text, labels, revision: next?.revision ?? null, goingRevision, sentBy: AT },
      ASHA,
    );
  }
  const { next } = await messageWords(env.DB, DEMO);
  const given = { message: DEMO, revision: next?.revision ?? "", sentBy: AT, flows: [] };
  const outcome = await approveWording(env.DB, given, ASHA);
  expect(outcome).toEqual({ outcome: "approved" });
}

const submit = () => submitApproved(context().at);
const read = (minutes = 15) => readAnswers(context({ now: () => later(minutes) }).at);

const standing = async () => {
  const { results } = await env.DB.prepare(
    "SELECT language, status, reason FROM message_wording_texts ORDER BY language",
  ).all<{ language: ChatLanguage; status: string; reason: string | null }>();
  return Object.fromEntries(results.map(({ language, status, reason }) => [language, [status, reason]]));
};

/** Whether clients get the new words, which must be in both languages or in neither. */
async function goesNew(): Promise<boolean> {
  const { going } = await messageWords(env.DB, DEMO);
  const isNew = (["en", "hi"] as const).map((language) => going[language]?.body.endsWith(ENDING[language]) === true);
  expect(isNew[0]).toBe(isNew[1]);
  return isNew[0] === true;
}

const bothAre = (status: string) => ({ en: { status }, hi: { status } });

describe("the words we approved", () => {
  it("go to WhatsApp in each language, under the version's own name", async () => {
    await approved();
    const { at, calls } = context();
    expect(await submitApproved(at)).toBe(2);
    const sent = calls.map(
      ({ body }) => JSON.parse(body) as { template_name: string; language: string; category: string },
    );
    expect(sent.map(({ language }) => language)).toEqual(["en", "hi"]);
    expect(new Set(sent.map(({ template_name: name }) => name))).toEqual(new Set([await nameNow()]));
    expect(await standing()).toEqual({ en: ["with_whatsapp", null], hi: ["with_whatsapp", null] });
    expect(await goesNew()).toBe(false);
  });

  it("wait where the environment submits none", async () => {
    await approved();
    const { at, calls } = context({}, false);
    expect(await submitApproved(at)).toBe(0);
    expect(calls).toEqual([]);
    expect(await standing()).toEqual({ en: ["approved", null], hi: ["approved", null] });
  });

  it("are not sent before we approve them", async () => {
    const { going } = await messageWords(env.DB, DEMO);
    if (going.en === null) throw new Error("no words");
    const labels = going.en.buttons.map((button) => ("label" in button ? button.label : ""));
    const text = `${inParams(going.en)}\nSee you soon.`;
    const given = {
      message: DEMO,
      language: "en",
      text,
      labels,
      revision: null,
      goingRevision: null,
      sentBy: AT,
    } as const;
    expect(await setWording(env.DB, given, ASHA)).toEqual({ outcome: "set" });
    expect(await submit()).toBe(0);
  });

  it("are sent once by two runs at once", async () => {
    await approved();
    const [one, two] = [context(), context()];
    await Promise.all([submitApproved(one.at), submitApproved(two.at)]);
    expect([...one.calls, ...two.calls]).toHaveLength(2);
  });

  it("are not sent again where the answer was lost, and are found by their name", async () => {
    await approved();
    msg91.submit = () => {
      throw new DOMException("late", "TimeoutError");
    };
    expect(await submit()).toBe(0);
    expect(await submit()).toBe(0);
    expect(await standing()).toEqual({ en: ["asked", null], hi: ["asked", null] });
    const again = context();
    await submitApproved(again.at);
    expect(again.calls).toEqual([]);
    msg91.holds = bothAre("PENDING");
    expect(await read()).toBe(2);
    expect(await standing()).toEqual({ en: ["with_whatsapp", null], hi: ["with_whatsapp", null] });
  });

  it("are told as never received only an hour after an answer was lost", async () => {
    await approved();
    msg91.submit = () => json({}, 502);
    await submit();
    await submit();
    expect(await read(59)).toBe(0);
    expect(await read(60)).toBe(2);
    expect(await standing()).toEqual({ en: ["refused", NOT_RECEIVED], hi: ["refused", NOT_RECEIVED] });
  });

  it("wait for the next run after an answer that can't be read", async () => {
    await approved();
    msg91.submit = () => new Response("<html>", { status: 200 });
    const { at, calls } = context();
    await submitApproved(at);
    expect(calls).toHaveLength(1);
    expect(await standing()).toEqual({ en: ["asked", null], hi: ["approved", null] });
  });

  it("wait for the next run where this one has no calls left", async () => {
    await approved();
    const { at, calls } = context({ budget: createCallBudget(1) });
    expect(await submitApproved(at)).toBe(1);
    expect(calls).toHaveLength(1);
    expect(await standing()).toEqual({ en: ["with_whatsapp", null], hi: ["approved", null] });
  });

  it("wait for the next run where our key is refused", async () => {
    await approved();
    msg91.submit = () => json({ hasError: true }, 401);
    const { at, calls } = context();
    await submitApproved(at);
    expect(calls).toHaveLength(1);
    expect(await standing()).toEqual({ en: ["approved", null], hi: ["approved", null] });
  });

  it("end where MSG91 refuses one language, and the other is not sent", async () => {
    await approved();
    msg91.submit = () => json({ hasError: true, errors: "Body is too long" });
    const { at, calls } = context();
    await submitApproved(at);
    await submitApproved(at);
    expect(calls).toHaveLength(1);
    expect(await standing()).toEqual({ en: ["refused", "Body is too long"], hi: ["approved", null] });
  });

  it.each([{ errors: { body: ["too long"] } }, { errors: '{"code":100}' }, {}])(
    "keep no reason where MSG91 refuses them in no plain sentence, and log its answer: %j",
    async (said) => {
      await approved();
      const logs = captureLogs();
      msg91.submit = () => json({ hasError: true, ...said });
      await submit();
      expect((await standing()).en).toEqual(["refused", null]);
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "message_words_refused" }));
    },
  );
});

describe("the job", () => {
  /** A run of it with this many outside calls left: what it asked MSG91, by address. */
  const runJob = async (left: number): Promise<string[]> => {
    const { at, calls } = context();
    const messaging = { ...LOCAL_CONFIG.settings.messaging, msg91: at.msg91 };
    const job = {
      env,
      deps: fakeDependencies({ fetch: at.fetch, now: () => later(15) }),
      config: { ...LOCAL_CONFIG, settings: { ...LOCAL_CONFIG.settings, messaging } },
      log,
      budget: createCallBudget(left),
    } as unknown as CronContext;
    await FLOW_JOBS.find(({ name }) => name === "message_words")?.run(job);
    return calls.map(({ url }) => url);
  };

  // WhatsApp has the English, and the Hindi waits to be sent.
  beforeEach(async () => {
    await approved();
    await submitApproved(context({ budget: createCallBudget(1) }).at);
    msg91.holds = { en: { status: "PENDING" } };
  });

  it("reads WhatsApp's answers, then sends what waits", async () => {
    expect(await runJob(2)).toEqual([listUrl(NUMBER), SUBMIT_URL]);
    expect((await standing()).hi).toEqual(["with_whatsapp", null]);
  });

  it("makes no more calls than its run has left", async () => {
    expect(await runJob(0)).toEqual([]);
    expect(await runJob(1)).toEqual([listUrl(NUMBER)]);
    expect((await standing()).hi).toEqual(["approved", null]);
  });

  it("sends nothing after a list it cannot read", async () => {
    msg91.list = () => json({}, 502);
    expect(await runJob(5)).toEqual([listUrl(NUMBER)]);
    expect((await standing()).hi).toEqual(["approved", null]);
  });
});

describe("words taken back, changed and approved again", () => {
  it("are never sent under the name the first ones had", async () => {
    await approved();
    const { at, calls } = context();
    const rename = () => env.DB.prepare("UPDATE message_wordings SET name = 'another_name'").run();
    const db = new Proxy(env.DB, {
      get(real, key) {
        if (key !== "prepare") return real.batch.bind(real);
        return (sql: string) => {
          // Another's edit and approval, between this run's reading the words and its claim of them.
          if (!sql.includes("SET status = 'asked'")) return real.prepare(sql);
          return {
            bind: (...values: unknown[]) => ({
              run: async () => {
                await rename();
                return real
                  .prepare(sql)
                  .bind(...values)
                  .run();
              },
            }),
          };
        };
      },
    });
    expect(await submitApproved({ ...at, db })).toBe(0);
    expect(calls).toEqual([]);
    expect(await standing()).toEqual({ en: ["approved", null], hi: ["approved", null] });
  });
});

describe("WhatsApp's answer", () => {
  beforeEach(async () => {
    await approved();
    await submit();
  });

  it("puts the new words out once it has passed both languages", async () => {
    msg91.holds = { en: { status: "APPROVED" }, hi: { status: "PENDING" } };
    await read(15);
    expect(await goesNew()).toBe(false);
    msg91.holds = bothAre("APPROVED");
    await read(30);
    expect(await goesNew()).toBe(true);
  });

  it("keeps the old words while it does not say how it files the new ones", async () => {
    msg91.category = null;
    msg91.holds = bothAre("PENDING");
    await read(5);
    expect(unclear()).toEqual([]);
    msg91.holds = bothAre("APPROVED");
    await read();
    expect(await goesNew()).toBe(false);
    expect(unclear()).toEqual([
      ["warn", "en", "APPROVED", null],
      ["warn", "hi", "APPROVED", null],
    ]);
    msg91.category = "UTILITY";
    await read(30);
    expect(await goesNew()).toBe(true);
  });

  it("changes nothing the second time, and nothing where it never comes", async () => {
    expect(await read(23 * 60)).toBe(0);
    expect(await goesNew()).toBe(false);
    msg91.holds = bothAre("APPROVED");
    expect(await read(23 * 60 + 15)).toBe(2);
    expect(await read(23 * 60 + 30)).toBe(0);
    expect(await goesNew()).toBe(true);
  });

  it("is given up on a day after MSG91 took words it never lists, and not where it listed them once", async () => {
    msg91.holds = { hi: { status: "PENDING" } };
    await read(15);
    msg91.holds = {};
    expect(await read(24 * 60)).toBe(1);
    expect(await standing()).toEqual({ en: ["refused", NOT_RECEIVED], hi: ["with_whatsapp", null] });
  });

  it("is still read for the other language once one is refused", async () => {
    msg91.holds = { en: { status: "PENDING" }, hi: { status: "REJECTED" } };
    await read(15);
    msg91.holds = { en: { status: "REJECTED", reason: "SCAM" }, hi: { status: "REJECTED" } };
    expect(await read(30)).toBe(1);
    expect(await standing()).toEqual({ en: ["refused", "SCAM"], hi: ["refused", "REJECTED"] });
  });

  it("keeps when the new words first went out, and nothing where they never did", async () => {
    const wentOut = async () => (await messageWords(env.DB, DEMO)).next?.wentOutAt;
    msg91.holds = { en: { status: "APPROVED" }, hi: { status: "PENDING" } };
    await read(15);
    expect(await wentOut()).toBeNull();
    msg91.holds = bothAre("APPROVED");
    await read(30);
    await read(45);
    msg91.holds = bothAre("PAUSED");
    await read(60);
    expect(await goesNew()).toBe(false);
    expect(await wentOut()).toBe(later(30).toISOString());
  });

  it("keeps the old words where one language is refused, with its reason", async () => {
    msg91.holds = { en: { status: "APPROVED" }, hi: { status: "REJECTED", reason: "TAG_CONTENT_MISMATCH" } };
    await read();
    expect(await standing()).toEqual({ en: ["passed", null], hi: ["refused", "TAG_CONTENT_MISMATCH"] });
    expect(await goesNew()).toBe(false);
  });

  it("keeps the old words where it passes them as promotional", async () => {
    msg91.holds = bothAre("APPROVED");
    msg91.category = "MARKETING";
    await read();
    expect(await standing()).toEqual({ en: ["promotional", null], hi: ["promotional", null] });
    expect(await goesNew()).toBe(false);
  });

  it.each(["PAUSED", "DISABLED", "REJECTED", "DELETED"])(
    "brings both old ones back where one is %s",
    async (status) => {
      msg91.holds = bothAre("APPROVED");
      await read(15);
      expect(await goesNew()).toBe(true);
      msg91.holds = { en: { status: "APPROVED" }, hi: { status } };
      await read(30);
      expect(await standing()).toEqual({ en: ["passed", null], hi: ["refused", status] });
      expect(await goesNew()).toBe(false);
    },
  );

  it("changes nothing where it was asked for before the one kept", async () => {
    msg91.holds = bothAre("APPROVED");
    await read(30);
    msg91.holds = bothAre("REJECTED");
    await read(15);
    expect(await goesNew()).toBe(true);
  });

  it("takes no pass back where it comes out of order, as still being read", async () => {
    msg91.holds = bothAre("APPROVED");
    await read(15);
    msg91.holds = { en: { status: "APPROVED" }, hi: { status: "PENDING" } };
    expect(await read(30)).toBe(0);
    expect(await goesNew()).toBe(true);
  });

  it("changes nothing where it is one we do not know, or there is no list", async () => {
    msg91.holds = { en: { status: "SOMETHING_NEW" }, hi: { status: "IN_APPEAL" } };
    expect(await read(15)).toBe(0);
    expect(unclear()).toEqual([["warn", "en", "SOMETHING_NEW", "UTILITY"]]);
    msg91.holds = bothAre("APPROVED");
    await read(30);
    msg91.holds = {};
    expect(await read(45)).toBe(0);
    expect(await goesNew()).toBe(true);
  });

  it("ends words it lists no more for a day as ones deleted there, and brings both old ones back", async () => {
    msg91.holds = bothAre("APPROVED");
    await read(15);
    msg91.holds = {};
    expect([await read(30), await read(15 + 24 * 60)]).toEqual([0, 0]);
    expect(await goesNew()).toBe(true);
    expect(await read(30 + 24 * 60)).toBe(2);
    expect(await standing()).toEqual({ en: ["refused", "DELETED"], hi: ["refused", "DELETED"] });
    expect(await goesNew()).toBe(false);
  });

  it("counts that day afresh once it lists them again", async () => {
    msg91.holds = bothAre("APPROVED");
    await read(15);
    msg91.holds = {};
    await read(30);
    msg91.holds = bothAre("APPROVED");
    await read(600);
    msg91.holds = {};
    await read(615);
    expect(await read(30 + 24 * 60)).toBe(0);
    expect(await goesNew()).toBe(true);
  });

  it("is read for the rest where one row cannot be, and that one logged", async () => {
    const broken = await words({ message: "cohort_app_v1", en: "with_whatsapp", hi: "with_whatsapp" });
    await env.DB.prepare("UPDATE message_wordings SET name = NULL WHERE id = ?1").bind(broken).run();
    msg91.holds = bothAre("APPROVED");
    expect(await read(15)).toBe(2);
    expect(await goesNew()).toBe(true);
    expect(logs.lines().filter(({ event }) => event === "message_words_broken")).toHaveLength(2);
  });

  it("is asked for only while WhatsApp has words of ours", async () => {
    msg91.holds = bothAre("REJECTED");
    await read(15);
    const { at, calls } = context({ now: () => later(30) });
    await readAnswers(at);
    expect(calls).toEqual([]);
  });
});
