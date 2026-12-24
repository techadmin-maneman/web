// New words given up, and the words going out left for those before (docs/decisions/0442-new-wording-goes-to-whatsapp.md):
// no message is ever locked for good, and what was let go never goes out again. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import { listFlows } from "../../../src/domain/flows/flows.ts";
import { sendingIn, type FlowInForce } from "../../../src/domain/messages/words-in-time.ts";
import { approveWording, inParams, setWording } from "../../../src/domain/messages/wording-edits.ts";
import { giveUpWording, goBack } from "../../../src/domain/messages/wordings-let-go.ts";
import { readAnswers, submitApproved } from "../../../src/domain/messages/wordings-at-whatsapp.ts";
import { messageWords, wordingsOf, wordingStandings, type Wording } from "../../../src/domain/messages/wordings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { listUrl, SUBMIT_URL } from "../../../src/providers/messaging/msg91-templates.ts";
import { captureLogs, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { log } from "./visit-messages-fixtures.ts";
import { changed } from "./wording-fixtures.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const AT = { flow: "booking", step: "demo_booked" };
const ASHA = { actor: { kind: "staff", id: "asha@team.test" } as const, requestId: "req-1", now: NOW };

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

const now = () => messageWords(env.DB, DEMO);

async function saveOver(db: D1Database, next: Wording | null, language: "en" | "hi" = "en", said?: string) {
  const { going, goingRevision } = await now();
  const form = next?.texts[language]?.form ?? going[language];
  if (form === null) throw new Error("no words");
  const labels = form.buttons.map((button) => ("label" in button ? button.label : ""));
  const text = said ?? changed(inParams(form), language);
  const given = { message: DEMO, language, text, labels, revision: next?.revision ?? null, goingRevision, sentBy: AT };
  return setWording(db, given, ASHA);
}
const edit = async (language: "en" | "hi" = "en") => (await saveOver(env.DB, (await now()).next, language)).outcome;
const approve = async () => {
  const { next } = await now();
  const given = { message: DEMO, revision: next?.revision ?? "", sentBy: AT, flows: [] };
  return (await approveWording(env.DB, given, ASHA)).outcome;
};
const giveUp = async (revision?: string) => {
  const named = { message: DEMO, revision: revision ?? (await now()).next?.revision ?? "", sentBy: AT };
  return (await giveUpWording(env.DB, named, ASHA)).outcome;
};
const back = async (revision?: string, flows: readonly FlowInForce[] = []) => {
  const named = { message: DEMO, revision: revision ?? (await now()).goingRevision ?? "", sentBy: AT };
  return (await goBack(env.DB, { ...named, flows }, ASHA)).outcome;
};

/** Where the newest version stands in each language. */
const mark = (en: string, hi = en) =>
  env.DB.prepare(
    `UPDATE message_wording_texts SET status = CASE language WHEN 'en' THEN ?1 ELSE ?2 END
     WHERE wording_id = (SELECT id FROM message_wordings ORDER BY version DESC LIMIT 1)`,
  )
    .bind(en, hi)
    .run();

/** The database, where something is done after the words were read and before a write of so many statements. */
const meanwhile = (statementsWritten: number, act: () => Promise<unknown>) =>
  new Proxy(env.DB, {
    get: (db, key) =>
      key === "batch"
        ? async (statements: D1PreparedStatement[]) => {
            if (statements.length === statementsWritten) await act();
            return db.batch(statements);
          }
        : db.prepare.bind(db),
  });
/** The statements that let words go, and those that write them. */
const [LETTING_GO, SAVING] = [3, 4];
const passingMeanwhile = () => meanwhile(LETTING_GO, () => mark("passed"));

/** The demo's next version, with WhatsApp's answer to it. */
async function version(en: string, hi = en): Promise<void> {
  expect(await edit()).toBe("set");
  expect(await approve()).toBe("approved");
  await mark(en, hi);
}

const english = async () => (await now()).going.en?.body;
const audits = async () =>
  (await env.DB.prepare("SELECT action FROM audit_log ORDER BY rowid").all<{ action: string }>()).results
    .map(({ action }) => action)
    .slice(-1);

/** MSG91, where every submission is taken and every template of ours has passed. */
function msg91(meanwhile: { submitting?: () => Promise<unknown>; listing?: () => Promise<unknown> } = {}) {
  const held = { name: "", languages: ["en", "hi"].map((language) => ({ language, status: "APPROVED" })) };
  const settings = { authKey: "key", integratedNumber: "919800000000", webhookToken: null, submitsWords: true };
  let submitted = 0;
  const { fetch } = fakeFetch({
    [SUBMIT_URL]: async () => {
      submitted += 1;
      await meanwhile.submitting?.();
      return json({ status: "success", hasError: false });
    },
    [listUrl(settings.integratedNumber)]: async () => {
      await meanwhile.listing?.();
      const name = (await env.DB.prepare("SELECT name FROM message_wordings").first<{ name: string }>())?.name ?? "";
      const languages = held.languages.map((each) => ({ ...each, category: "UTILITY" }));
      return json({ status: "success", hasError: false, data: [{ name, category: "UTILITY", languages }] });
    },
  });
  const budget = createCallBudget(40);
  const context = {
    db: env.DB,
    msg91: settings,
    environment: "production",
    fetch,
    now: () => NOW,
    log,
    budget,
  } as const;
  return { context, submitted: () => submitted };
}

describe("new words given up", () => {
  it.each([
    ["asked", "asked"],
    ["with_whatsapp", "with_whatsapp"],
    ["passed", "with_whatsapp"],
    ["with_whatsapp", "approved"],
    ["approved", "approved"],
    ["draft", "draft"],
    ["passed", "refused"],
  ])("end where the English stands as %s and the Hindi as %s, and the message may be changed", async (en, hi) => {
    const before = await english();
    await version(en, hi);
    expect(await giveUp()).toBe("let_go");
    expect((await now()).next).toBeNull();
    expect((await wordingStandings(env.DB)).has(DEMO)).toBe(false);
    expect(await english()).toBe(before);
    expect(await audits()).toEqual(["message_words.give_up"]);
    expect(await edit()).toBe("set");
    expect((await now()).next?.version).toBe(2);
  });

  it("never go out, should WhatsApp pass them after", async () => {
    const before = await english();
    await version("with_whatsapp");
    await giveUp();
    expect(await readAnswers(msg91().context)).toBe(0);
    await mark("passed");
    expect(await english()).toBe(before);
    expect((await wordingsOf(env.DB, DEMO))[0]?.wentOutAt).toBeNull();
  });

  it("never went out, where they were given up as WhatsApp's answer was read", async () => {
    const before = await english();
    await version("with_whatsapp");
    await readAnswers(msg91({ listing: () => giveUp() }).context);
    expect([await english(), (await wordingsOf(env.DB, DEMO))[0]?.wentOutAt]).toEqual([before, null]);
  });

  it("are not sent on where one language is on its way to WhatsApp", async () => {
    await version("approved");
    const { context, submitted } = msg91({ submitting: () => giveUp() });
    await submitApproved(context);
    expect(submitted()).toBe(1);
    expect(await submitApproved(context)).toBe(0);
    expect(submitted()).toBe(1);
  });

  it("are refused where they changed since, were given up first, or WhatsApp has passed both", async () => {
    await version("with_whatsapp");
    const revision = (await now()).next?.revision ?? "";
    expect(await giveUp("another")).toBe("conflict");
    expect((await Promise.all([giveUp(revision), giveUp(revision)])).sort()).toEqual(["conflict", "let_go"]);
    await version("with_whatsapp");
    const read = (await now()).next?.revision ?? "";
    const named = { message: DEMO, revision: read, sentBy: AT };
    expect(await giveUpWording(passingMeanwhile(), named, ASHA)).toEqual({ outcome: "conflict" });
    expect((await now()).goingRevision).toBe(read);
  });
});

describe("a version with a row that cannot be read", () => {
  it.each(["with_whatsapp", "passed", "one we do not know"])("is told as such at %s, and given up", async (status) => {
    const before = await english();
    await version(status);
    await env.DB.prepare("UPDATE message_wording_texts SET takes = '[9' WHERE language = 'hi'").run();
    const { going, next } = await now();
    expect([going.en?.body, next?.isUnread]).toEqual([before, true]);
    expect((await wordingStandings(env.DB)).get(DEMO)).toBe("unreadable");
    const given = { message: DEMO, revision: next?.revision ?? "", sentBy: AT };
    expect(await approveWording(env.DB, { ...given, flows: [] }, ASHA)).toEqual({ outcome: "unreadable" });
    const words = { ...given, language: "en" as const, text: "Hello.", labels: [], goingRevision: null };
    expect(await setWording(env.DB, words, ASHA)).toEqual({ outcome: "unreadable" });
    expect(await giveUp()).toBe("let_go");
    expect(await edit()).toBe("set");
  });
});

describe("going back", () => {
  it("is at once to the version before, then to the words the app came with", async () => {
    const first = await english();
    await version("passed");
    const second = await english();
    await version("passed", "refused");
    await version("passed");
    expect(await back()).toBe("let_go");
    expect(await audits()).toEqual(["message_words.go_back"]);
    expect([await english(), (await now()).next]).toEqual([second, null]);
    expect(await back()).toBe("let_go");
    expect([await english(), (await now()).goingRevision]).toEqual([first, null]);
    expect(await back()).toBe("conflict");
  });

  it("brings the second of the words told as its history, each time", async () => {
    const told = async () => (await now()).history.map(({ forms }) => forms.en?.body);
    const first = await english();
    expect(await told()).toEqual([first]);
    await version("passed");
    const second = await english();
    await version("passed", "refused");
    await version("passed");
    const third = await english();
    expect(await told()).toEqual([third, second, first]);
    expect((await now()).history.map(({ approved }) => approved?.by ?? null)).toEqual([
      "asha@team.test",
      "asha@team.test",
      null,
    ]);
    await back();
    expect([await english(), await told()]).toEqual([second, [second, first]]);
  });

  it("tells of none past words that cannot be read, but the ones the app came with", async () => {
    const first = await english();
    await version("passed");
    await version("passed");
    await env.DB.prepare(
      `UPDATE message_wording_texts SET takes = '[9'
       WHERE wording_id = (SELECT id FROM message_wordings ORDER BY version LIMIT 1)`,
    ).run();
    const second = await english();
    expect((await now()).history.map(({ forms }) => forms.en?.body)).toEqual([second, first]);
    await back();
    expect(await english()).toBe(first);
  });

  it("is done once by two at once, and not from words others have since replaced", async () => {
    await version("passed");
    const second = await english();
    const stale = (await now()).goingRevision ?? "";
    await version("passed");
    expect(await back(stale)).toBe("conflict");
    const revision = (await now()).goingRevision ?? "";
    expect((await Promise.all([back(revision), back(revision)])).sort()).toEqual(["conflict", "let_go"]);
    expect(await english()).toBe(second);
  });

  it("is refused where a flow that sends it was published since it was read", async () => {
    await version("passed");
    const read = sendingIn(await listFlows(env.DB, NOW, log), DEMO);
    expect(read.map(({ id }) => id)).toEqual(["booking"]);
    const older = read.map((flow) => ({ ...flow, version: flow.version - 1 }));
    expect(await back(undefined, older)).toBe("conflict");
    expect(await back(undefined, read)).toBe("let_go");
  });

  it("is refused where WhatsApp passed newer words since they were read", async () => {
    await version("passed");
    const named = { message: DEMO, revision: (await now()).goingRevision ?? "", sentBy: AT, flows: [] };
    await version("with_whatsapp");
    expect(await goBack(passingMeanwhile(), named, ASHA)).toEqual({ outcome: "conflict" });
    expect((await wordingsOf(env.DB, DEMO)).map(({ isLetGo }) => isLetGo)).toEqual([false, false]);
  });

  it.each([
    ["with_whatsapp", "with_whatsapp"],
    ["passed", "with_whatsapp"],
    ["asked", "approved"],
    ["approved", "approved"],
  ])("holds should WhatsApp pass newer words after, at %s and %s, until ops approve others", async (en, hi) => {
    const first = await english();
    await version("passed");
    await version(en, hi);
    expect(await back()).toBe("let_go");
    expect((await now()).next).toBeNull();
    const { context, submitted } = msg91();
    expect([await submitApproved(context), submitted()]).toEqual([0, 0]);
    await mark("passed");
    expect(await english()).toBe(first);
    await version("passed");
    expect(await english()).not.toBe(first);
  });

  it("leaves newer words that reach nobody by themselves: a draft, and ones WhatsApp refused", async () => {
    await version("passed");
    await edit();
    expect(await back()).toBe("let_go");
    expect((await now()).next?.version).toBe(2);
    await approve();
    await mark("passed");
    await version("passed", "refused");
    expect(await back()).toBe("let_go");
    expect((await now()).next?.texts.hi?.status).toBe("refused");
  });

  it("refuses a save to newer words it let go meanwhile", async () => {
    await version("passed");
    await version("approved");
    const { next } = await now();
    expect((await saveOver(goingBackMeanwhile(), next)).outcome).toBe("conflict");
    expect((await now()).next).toBeNull();
  });

  it("refuses a save made on the words it left: the first new ones, and a draft's", async () => {
    await version("passed");
    expect((await saveOver(goingBackMeanwhile(), null)).outcome).toBe("conflict");
    expect([(await now()).next, (await wordingsOf(env.DB, DEMO)).length]).toEqual([null, 1]);

    await version("passed");
    await edit();
    const { next } = await now();
    expect((await saveOver(goingBackMeanwhile(), next)).outcome).toBe("conflict");
    expect((await now()).next?.revision).toBe(next?.revision);
  });

  it("refuses a save back to the words it left, and keeps the draft", async () => {
    await version("passed");
    await edit();
    const { going, next } = await now();
    if (going.en === null) throw new Error("no words");
    const goingBack = meanwhile(LETTING_GO, async () => {
      expect(await back()).toBe("let_go");
    });
    expect((await saveOver(goingBack, next, "en", inParams(going.en))).outcome).toBe("conflict");
    expect((await now()).next?.revision).toBe(next?.revision);
  });
});

const goingBackMeanwhile = () =>
  meanwhile(SAVING, async () => {
    expect(await back()).toBe("let_go");
  });

describe("a save as new words are let go", () => {
  it("loses to them where it comes second", async () => {
    await version("refused", "passed");
    const { next } = await now();
    const givingUp = meanwhile(SAVING, async () => {
      expect(await giveUp()).toBe("let_go");
    });
    expect((await saveOver(givingUp, next)).outcome).toBe("conflict");
    expect((await now()).next).toBeNull();
  });

  it("holds where it comes first, and they are not", async () => {
    await version("refused", "passed");
    const named = { message: DEMO, revision: (await now()).next?.revision ?? "", sentBy: AT };
    const saving = meanwhile(LETTING_GO, async () => {
      expect(await edit()).toBe("set");
    });
    expect(await giveUpWording(saving, named, ASHA)).toEqual({ outcome: "conflict" });
    expect((await wordingsOf(env.DB, DEMO)).map(({ isLetGo }) => isLetGo)).toEqual([false, false]);
  });
});

describe("a draft that says what goes out, once WhatsApp takes back the words between", () => {
  it("is dropped when it is saved, unchanged", async () => {
    await version("passed");
    const { going } = await now();
    if (going.en === null) throw new Error("no words");
    await version("passed");
    expect((await saveOver(env.DB, null, "en", inParams(going.en))).outcome).toBe("set");
    await env.DB.prepare(
      "UPDATE message_wording_texts SET status = 'refused' WHERE wording_id = (SELECT id FROM message_wordings WHERE version = 2)",
    ).run();
    const { next } = await now();
    expect(next?.version).toBe(3);
    expect((await saveOver(env.DB, next, "en", inParams(going.en))).outcome).toBe("set");
    expect((await now()).next).toBeNull();
  });
});
