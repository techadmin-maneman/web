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
} from "../../../src/domain/messages/own-messages.ts";
import { approveWording, setWording } from "../../../src/domain/messages/wording-edits.ts";
import { goBack } from "../../../src/domain/messages/wordings-let-go.ts";
import { messageWords } from "../../../src/domain/messages/wordings.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";
import { aboutTheirVisit, added, ASHA, beatenBy, BOOK, passAll, promotional, STOP } from "./own-message-fixtures.ts";

const AT = { flow: "after", step: "thanks" };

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
      (await approveWording(env.DB, { message: id, revision: await revision(), sentBy: AT, flows: [] }, ASHA)).outcome;
    expect(await approve()).toBe("buttons_differ");
    const given = { message: id, language: "hi", text: hi?.text ?? "", labels: hi?.labels ?? [], sentBy: AT } as const;
    expect(
      await setWording(
        env.DB,
        { ...given, goingRevision: null, revision: await revision(), ...(own && { own }) },
        ASHA,
      ),
    ).toEqual({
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

  const run = (sql: string, ...values: (string | number)[]) =>
    env.DB.prepare(sql)
      .bind(...values)
      .run();
  /** A version of a flow that sends it, in force from when the version is given. */
  const sentBy = (id: string, version: number, more: object = {}) =>
    run(
      "INSERT INTO flow_versions (flow_id, version, live_at, definition) VALUES ('after', ?1, ?2, ?3)",
      ...[version, NOW.toISOString()],
      JSON.stringify({ steps: [{ id: "say", kind: "message", template: id, ...more }] }),
    );
  const toVisit = async (id: OwnMessageId) => {
    const { revision = "" } = (await ownMessage(env.DB, id)) ?? {};
    return (await changeOwnMessage(env.DB, { id, name: "Another day", kind: "visit", revision }, ASHA)).outcome;
  };

  it("keeps its kind, and may be renamed, while a flow that is on sends it", async () => {
    const id = await added();
    await sentBy(id, 90);
    expect(await toVisit(id)).toBe("in_use");
    const { kind, revision = "" } = (await ownMessage(env.DB, id)) ?? {};
    expect(kind).toBe("promotional");
    const renamed = { id, name: "Another day", kind: "promotional", revision } as const;
    expect(await changeOwnMessage(env.DB, renamed, ASHA)).toEqual({ outcome: "changed" });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'after'");
    expect(await toVisit(id)).toBe("changed");
  });

  it("keeps its kind while someone is still in a version before that sends it", async () => {
    const id = await added();
    await sentBy(id, 90);
    await sentBy("review_request_v1", 91);
    await aPerson({ id: "p" });
    await run(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
         started_at) VALUES ('r', 'after', 90, 'p', 'person', 'p', 'number_left', ?1, ?1, ?1)`,
      NOW.toISOString(),
    );
    expect(await toVisit(id)).toBe("in_use");
    // Off, its flow still sends it to whoever ops let finish.
    await run("UPDATE flows SET is_on = 0 WHERE id = 'after'");
    expect(await toVisit(id)).toBe("in_use");
    await run("UPDATE flow_runs SET ended_at = ?1, outcome = 'done'", NOW.toISOString());
    expect(await toVisit(id)).toBe("changed");
  });

  it("keeps its kind while the version this release runs sends it, under one of a later release", async () => {
    const id = await added();
    await sentBy(id, 90);
    await sentBy("review_request_v1", 91);
    await run("UPDATE flow_versions SET engine = ?1 WHERE flow_id = 'after' AND version = 91", ENGINE + 1);
    expect(await toVisit(id)).toBe("in_use");
  });

  it("may change where the step that sends it is switched off", async () => {
    const id = await added();
    await sentBy(id, 90, { off: true });
    expect(await toVisit(id)).toBe("changed");
  });

  it("keeps its kind while its new words cannot be read, as they would be lost", async () => {
    const id = await added();
    await run("UPDATE message_wording_texts SET buttons = '[{}]' WHERE language = 'hi'");
    expect(await toVisit(id)).toBe("unreadable");
    expect(await ownMessage(env.DB, id)).toMatchObject({ kind: "promotional" });
  });

  it("is refused where someone's change, new words or a flow comes between the look and the write", async () => {
    const id = await added();
    const now = async () => {
      const row = await ownMessage(env.DB, id);
      const words = await messageWords(env.DB, id);
      return { row, revision: row?.revision ?? "", next: words.next?.revision ?? null };
    };
    const toVisits = async (db: D1Database) => {
      const { revision } = await now();
      return (await changeOwnMessage(db, { id, name: "Another day", kind: "visit", revision }, ASHA)).outcome;
    };
    const write = async (db: D1Database, text: string) => {
      const { row, next } = await now();
      const own = ownWordsOf(row, BOOK);
      const labels = row?.kind === "visit" ? ["Pick a day"] : ["Pick a day", STOP.en];
      const words = { message: id, language: "en", text, labels, revision: next, sentBy: AT } as const;
      return (await setWording(db, { ...words, goingRevision: null, ...(own && { own }) }, ASHA)).outcome;
    };
    const rename = async () => {
      const { revision } = await now();
      return changeOwnMessage(env.DB, { id, name: "Any day", kind: "promotional", revision }, ASHA);
    };
    expect(await toVisits(beatenBy(rename))).toBe("conflict");
    expect((await now()).row).toMatchObject({ name: "Any day", kind: "promotional" });
    expect(await toVisits(beatenBy(() => write(env.DB, "Hi {{1}}, any day.")))).toBe("conflict");
    expect((await messageWords(env.DB, id)).next?.texts.en?.form.body).toBe("Hi {{1}}, any day.");
    expect(await toVisits(beatenBy(() => sentBy(id, 90)))).toBe("conflict");
    await run("UPDATE flows SET is_on = 0 WHERE id = 'after'");
    expect(
      await write(
        beatenBy(() => toVisits(env.DB)),
        "Hi {{1}}, one more.",
      ),
    ).toBe("conflict");
    expect((await now()).row?.kind).toBe("visit");
  });
});

describe("the visit's day, once a flow about none sends the message too", () => {
  const visits = () => added(aboutTheirVisit());
  const own = { kind: "visit", aboutVisit: false, bookingPage: BOOK } as const;

  it("is refused in new words, and as words that say it are approved", async () => {
    const id = await visits();
    const revision = (await messageWords(env.DB, id)).next?.revision ?? "";
    const words = {
      message: id,
      language: "en",
      text: "Hi {{1}}, see you {{2}} then.",
      labels: [],
      goingRevision: null,
      sentBy: AT,
    } as const;
    expect(await setWording(env.DB, { ...words, revision, own }, ASHA)).toEqual({ outcome: "visit_day" });
    const approval = { message: id, revision, sentBy: AT, flows: [] };
    expect(await approveWording(env.DB, { ...approval, own }, ASHA)).toEqual({ outcome: "visit_day" });
    expect(await approveWording(env.DB, { ...approval, own: { ...own, aboutVisit: true } }, ASHA)).toEqual({
      outcome: "approved",
    });
  });

  it("is refused in the words before, which ops would go back to", async () => {
    const id = await visits();
    const approved = async () => {
      const revision = (await messageWords(env.DB, id)).next?.revision ?? "";
      expect(await approveWording(env.DB, { message: id, revision, sentBy: AT, flows: [] }, ASHA)).toEqual({
        outcome: "approved",
      });
      await passAll(id);
    };
    await approved();
    for (const [language, text] of [
      ["en", "Hi {{1}}, see you soon."],
      ["hi", "नमस्ते {{1}}, जल्द मिलते हैं।"],
    ] as const) {
      const { goingRevision, next } = await messageWords(env.DB, id);
      const over = { goingRevision, revision: next?.revision ?? null };
      await setWording(env.DB, { message: id, language, text, labels: [], ...over, sentBy: AT, own }, ASHA);
    }
    await approved();
    const revision = (await messageWords(env.DB, id)).goingRevision ?? "";
    const back = { message: id, revision, sentBy: AT, flows: [] };
    expect(await goBack(env.DB, { ...back, own }, ASHA)).toEqual({ outcome: "visit_day" });
    expect(await goBack(env.DB, back, ASHA)).toEqual({ outcome: "let_go" });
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

  it("waits to be approved where WhatsApp has not passed the first's own template", async () => {
    await env.DB.prepare(
      `UPDATE message_template_texts SET status = 'awaiting'
       WHERE language = 'en' AND name IN (SELECT name FROM message_template_versions WHERE message = 'fit_nudge_v1')`,
    ).run();
    const copied = await copyMessage(env.DB, { from: "fit_nudge_v1", name: "The nudge (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    const { going, next } = await messageWords(env.DB, copied.id);
    expect(going).toEqual({ en: null, hi: null });
    expect(next?.texts.en?.status).toBe("draft");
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
