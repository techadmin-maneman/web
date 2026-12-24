// The flows' API (src/routes/ops/flows.ts, src/domain/flows/flows.ts; docs/decisions/0436-flows-as-data.md): every
// flow, one in full with what its linked settings stand at, one with a draft, and one whose rows are broken.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { aPerson } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { added, passAll } from "../messages/own-message-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

interface Summary {
  id: string;
  name: string;
  on: boolean;
  locked: boolean;
  problems: string[];
  starts: string[];
  only_for: string[];
  messages: string[];
  version: number | null;
  published_by: string | null;
  draft: number | null;
  in_it: number | null;
  calls: number;
  awaiting: number;
  new_words: string | null;
}

interface Version {
  version: number;
  published_at: string | null;
  published_by: string | null;
  definition: { steps: { id: string }[] } | null;
  problems: string[];
}

interface Flow extends Omit<
  Summary,
  "starts" | "only_for" | "messages" | "calls" | "awaiting" | "new_words" | "draft" | "published_by"
> {
  step_locks: Record<string, string> | null;
  versions: Version[];
  links: { setting: string; key?: string; value: number | null }[];
  reminder_hour: number | null;
  promotion_hours: { opens: number; closes: number; now: boolean };
  call_hours: { opens: number; closes: number };
  waiting: Record<string, number>;
  messages: {
    template: string;
    name: string | null;
    approved: boolean;
    consent: string | null;
    promotional: boolean;
    en: { body: string; buttons: string[]; stop: string | null } | null;
    hi: { body: string } | null;
    hi_approved: boolean;
    new_words: string | null;
  }[];
}

let ops: App;

const flows = async () => (await (await request(ops, "/api/flows")).json<{ flows: Summary[] }>()).flows;
const flow = async (id: string) => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Flow }>()).flow;
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

const set = (name: string, value: unknown) =>
  run(
    "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, 'growth@maneman.in', ?3)",
    name,
    JSON.stringify(value),
    NOW.toISOString(),
  );

const DRAFT = `INSERT INTO flow_versions (flow_id, version, definition)
  SELECT flow_id, 2, definition FROM flow_versions WHERE flow_id = ?1`;

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("the flows", () => {
  it("lists all seventeen in order, each on and whole, with what starts it", async () => {
    const listed = await flows();
    expect(listed.map(({ id }) => id)).toEqual(
      "tryon waitlist booking site day after fit service recall payments moves credits referrals next own code account".split(
        " ",
      ),
    );
    expect(listed.filter(({ on, problems }) => !on || problems.length > 0)).toEqual([]);
    expect(listed.filter(({ version }) => version === 2).map(({ id }) => id)).toEqual(
      "day after fit service credits next own".split(" "),
    );
    expect(listed[0]).toMatchObject({ name: "Try-on", locked: false, starts: ["tryon_done"], draft: null });
    expect(listed.filter(({ locked }) => locked).map(({ id }) => id)).toEqual(["payments", "code", "account"]);
  });

  it("gives one in full, with what each setting it links to stands at now", async () => {
    const before = await flow("credits");
    expect(before.versions.map(({ version, published_by }) => [version, published_by])).toEqual([
      [2, null],
      [1, null],
    ]);
    expect(before.links.map(({ setting, key }) => `${setting}.${key ?? ""}`)).toEqual([
      "credit_reminder_days.first",
      "credit_reminder_days.last",
    ]);
    await set("credit_reminder_days", { first: 41, last: 11 });
    await set("reminder_hour", 19);
    expect(before.call_hours).toEqual({ opens: 540, closes: 1260 });
    await set("call_hours", { opens: 660, closes: 1080 });
    const after = await flow("credits");
    expect(after.links.map(({ value }) => value)).toEqual([41, 11]);
    expect(after.reminder_hour).toBe(19);
    expect(after.call_hours).toEqual({ opens: 660, closes: 1080 });
  });

  it("gives the hours of its promotional messages, whether they are on now, and which messages keep them", async () => {
    // It is noon in India.
    expect((await flow("own")).promotion_hours).toEqual({ opens: 540, closes: 1260, now: true });
    await set("promotion_hours", { opens: 780, closes: 1260 });
    const { promotion_hours: hours, messages } = await flow("own");
    expect(hours).toEqual({ opens: 780, closes: 1260, now: false });
    const kept = messages.flatMap(({ template, promotional }) => (promotional ? [template] : []));
    expect(kept.toSorted()).toEqual(["own_patch_nudge_v1", "own_patch_welcome_v1"]);
  });

  it("tells, in the list and in the flow, of a wait its settings put before the one it follows", async () => {
    await set("check_in_days", { first: 10, second: 21 });
    const first = "week comes before first_days, which it follows";
    const problems = [first, "day_none comes before first_days, which it follows"];
    expect((await flows()).filter((each) => each.problems.length > 0)).toMatchObject([{ id: "fit", problems }]);
    const week = { step: "first_days", before: "week" };
    expect(await flow("fit")).toMatchObject({
      problems,
      versions: [
        { problems, swapped: [week, { step: "first_days", before: "day_none" }] },
        { problems: [first], swapped: [week] },
      ],
    });
  });

  it("keeps a draft apart from the version in force, which a later one published replaces", async () => {
    await run(DRAFT, "tryon");
    const drafted = await flow("tryon");
    expect(drafted).toMatchObject({ version: 1, versions: [{ version: 2, published_at: null }, { version: 1 }] });
    expect((await flows())[0]).toMatchObject({ version: 1, draft: 2 });

    await run(
      "UPDATE flow_versions SET live_at = ?1, published_by = 'growth@maneman.in' WHERE flow_id = 'tryon' AND version = 2",
      NOW.toISOString(),
    );
    expect((await flows())[0]).toMatchObject({ version: 2, published_by: "growth@maneman.in", draft: null });
  });

  it("does not hold a draft's faults against the flow", async () => {
    await run(DRAFT, "tryon");
    await run("UPDATE flow_versions SET definition = '{' WHERE flow_id = 'tryon' AND version = 2");
    captureLogs();
    expect((await flows())[0]).toMatchObject({ version: 1, draft: 2, problems: [] });
    expect((await flow("tryon")).versions[0]).toMatchObject({
      definition: null,
      problems: ["version 2 cannot be read"],
    });
  });

  it.each([
    ["is not JSON", "definition = '{'", "version 1 cannot be read"],
    ["is of another shape", "definition = json_remove(definition, '$.starts')", "version 1 cannot be read"],
    [
      "leads nowhere",
      "definition = json_set(definition, '$.steps[0].next', 'gone')",
      "result leads to gone, which is missing",
    ],
  ])("tells of a version that %s beside the flow, and still gives the others", async (_, change, problem) => {
    await run(`UPDATE flow_versions SET ${change} WHERE flow_id = 'tryon'`);
    const { lines } = captureLogs();
    const [broken, ...others] = await flows();
    expect(broken?.problems).toContain(problem);
    expect(others.filter(({ problems }) => problems.length > 0)).toEqual([]);
    expect((await flow("tryon")).problems).toContain(problem);
    const unread = lines().filter(({ event }) => event === "flow_unreadable");
    expect(unread.length > 0).toBe(problem.endsWith("cannot be read"));
  });

  it("lists a flow with only a draft by what the draft holds, and finds nothing wrong with it", async () => {
    await run("UPDATE flow_versions SET live_at = NULL WHERE flow_id = 'booking'");
    expect((await flows()).find(({ id }) => id === "booking")).toMatchObject({
      version: null,
      draft: 1,
      starts: ["visit_booked"],
      only_for: ["demo"],
      messages: ["consultation_booked_v1", "one_visit_booked_v3", "one_visit_booked_v4"],
      problems: [],
    });
  });

  it("tells of a draft that cannot be read where nothing is published", async () => {
    captureLogs();
    await run("UPDATE flow_versions SET live_at = NULL, definition = '{' WHERE flow_id = 'booking'");
    const problems = ["version 1 cannot be read"];
    expect((await flows()).find(({ id }) => id === "booking")).toMatchObject({ version: null, draft: 1, problems });
    expect(await flow("booking")).toMatchObject({ problems });
  });

  it("tells of locks that cannot be read, and of a flow with no version", async () => {
    captureLogs();
    await run(`UPDATE flows SET step_locks = '{"result":"some"}' WHERE id = 'tryon'`);
    await run("DELETE FROM flow_versions WHERE flow_id = 'recall'");
    expect(await flow("tryon")).toMatchObject({ step_locks: null, problems: ["its locks cannot be read"] });
    expect(await flow("recall")).toMatchObject({
      version: null,
      versions: [],
      problems: ["it has no version"],
    });
  });

  it("counts the clients in a flow, each once, and where those on the version in force stand", async () => {
    const at = NOW.toISOString();
    for (const [id, mobile] of [
      ["p-1", "+919810000001"],
      ["p-2", "+919810000002"],
      ["p-3", "+919810000003"],
      ["p-4", "+919810000004"],
    ] as const) {
      await aPerson({ id, mobile_e164: mobile });
    }
    const runs = [
      { id: "two-visits-1", who: "p-1", version: 2, step: "week", walked: null, ended: null },
      { id: "two-visits-2", who: "p-1", version: 2, step: "week", walked: null, ended: null },
      { id: "moved-on", who: "p-2", version: 1, step: "nudge", walked: 2, ended: null },
      { id: "older", who: "p-3", version: 1, step: "week", walked: null, ended: null },
      { id: "over", who: "p-4", version: 2, step: "week", walked: null, ended: at },
    ];
    for (const { id, who, version, step, walked, ended } of runs) {
      await run(
        `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
           started_at, step, walked_version, ended_at, outcome)
         VALUES (?1, 'after', ?2, ?3, 'appointment', ?1, 'demo_done', '', ?4, ?4, ?5, ?6, ?7, ?8)`,
        id,
        version,
        who,
        at,
        step,
        walked,
        ended,
        ended === null ? null : "done",
      );
    }
    const counts = Object.fromEntries((await flows()).map(({ id, in_it, calls }) => [id, [in_it, calls]]));
    expect([counts.after, counts.fit]).toEqual([
      [3, 0],
      [0, 0],
    ]);
    // The engine holds nobody in these, though three of them wait: a count would say nobody waits.
    for (const id of ["recall", "moves", "referrals", "account"]) expect(counts[id]).toEqual([null, 0]);
    expect(await flow("after")).toMatchObject({ in_it: 3, on_older: 1, waiting: { week: 1, nudge: 1 } });
    expect(await flow("recall")).toMatchObject({ in_it: null, on_older: 0, waiting: {} });
    // A version with a call holds its runs' places apart, out of the reach of the release before.
    await run(
      `UPDATE flow_runs SET walked_version = NULL, on_version = 2, on_step = step, step = NULL WHERE id = 'moved-on'`,
    );
    expect(await flow("after")).toMatchObject({ in_it: 3, on_older: 1, waiting: { week: 1, nudge: 1 } });
  });

  it("gives what each message says, as its rows have it, and whether WhatsApp has approved it", async () => {
    await run(
      "UPDATE message_template_texts SET body = 'Hi {{1}}, changed.', takes = '[1]' WHERE name = 'fit_nudge_v1' AND language = 'en'",
    );
    const { messages } = await flow("after");
    expect(messages.map(({ consent }) => consent)).toEqual([
      "whatsapp_visits",
      "whatsapp_launches",
      "whatsapp_launches",
    ]);
    expect(messages.find(({ template }) => template === "fit_nudge_v1")?.en?.body).toBe("Hi Rohit, changed.");
    expect(messages.map(({ en }) => en?.stop)).toEqual([null, "Stop these messages", "Stop these messages"]);
    expect(messages.flatMap(({ en }) => en?.buttons)).not.toContain("Stop these messages");
    for (const { en, hi } of messages) expect(`${en?.body ?? "{{"} ${hi?.body ?? ""}`).not.toContain("{{");
    // Its words are WhatsApp's own.
    expect((await flow("code")).messages).toMatchObject([{ consent: null, en: null, hi: null, hi_approved: false }]);
  });

  it("tells of a message WhatsApp has not approved", async () => {
    await run("UPDATE message_template_texts SET status = 'awaiting' WHERE name LIKE 'recall_notice%'");
    expect((await flow("recall")).messages).toMatchObject([{ approved: false, hi_approved: false }]);
    expect((await flows()).find(({ id }) => id === "recall")?.awaiting).toBe(1);
  });

  it("tells Hindi that waits for WhatsApp from Hindi not written", async () => {
    const said = async (id: string, name: string) =>
      (await flow(id)).messages.find(({ template }) => template === name);
    expect(await said("payments", "custom_order_paid_v1")).toMatchObject({
      hi: { body: expect.any(String) as string },
      hi_approved: false,
    });
    expect(await said("payments", "advance_link_v1")).toMatchObject({ hi: null, hi_approved: false });
    expect(await said("day", "technician_arrived_v1")).toMatchObject({ hi_approved: true });
    // The Hindi shown is of the version that goes now, not of a newer one that waits whole.
    await run("UPDATE message_template_texts SET status = 'awaiting' WHERE name = 'consultation_booked_v2'");
    await run(
      "UPDATE message_template_texts SET status = 'awaiting' WHERE name = 'consultation_booked_v1' AND language = 'hi'",
    );
    await run("UPDATE message_template_texts SET body = 'newer', takes = '[]' WHERE name = 'consultation_booked_v2'");
    const booked = (await flow("booking")).messages.find(({ template }) => template.startsWith("consultation_booked"));
    expect(booked).toMatchObject({ approved: true, hi: { body: expect.any(String) as string }, hi_approved: false });
    expect([booked?.en?.body, booked?.hi?.body]).not.toContain("newer");
  });

  it("gives the words ops gave a message once WhatsApp has passed both languages, and the old until then", async () => {
    const said = async (id: string, name: string) =>
      (await flow(id)).messages.find(({ template }) => template === name);
    const reworded = async (message: string, hindi: string) => {
      await run(
        `INSERT INTO message_wordings (id, message, version, name, category, image_header, revision, created_at)
         VALUES ('${message}', '${message}', 1, '${message}_w1_abc', 'utility', 0, 'r', '2026-09-21T06:30:00.000Z')`,
      );
      await run(
        `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
         VALUES ('${message}', 'en', 'Pay {{1}} now.', '[2]', '[]', 'passed'),
                ('${message}', 'hi', 'अभी {{1}} दें।', '[2]', '[]', '${hindi}')`,
      );
    };
    const before = await said("payments", "advance_link_v1");
    await reworded("advance_link_v1", "with_whatsapp");
    const listed = async () => (await flows()).find(({ id }) => id === "payments")?.new_words;
    expect([before?.new_words, await said("payments", "advance_link_v1")]).toEqual([
      null,
      { ...before, new_words: "with_whatsapp" },
    ]);
    // The list tells the one that needs someone soonest.
    expect(await listed()).toBe("with_whatsapp");
    await reworded("custom_order_paid_v1", "refused");
    expect(await listed()).toBe("refused");
    // Switched off, it waits on nobody.
    await run(
      `UPDATE flow_versions SET definition = json_set(definition, (SELECT fullkey || '.off'
         FROM json_each(definition, '$.steps') WHERE value ->> '$.template' = 'custom_order_paid_v1'), json('true'))
       WHERE flow_id = 'payments'`,
    );
    expect(await listed()).toBe("with_whatsapp");
    await run("UPDATE message_wording_texts SET status = 'passed'");
    expect(await listed()).toBeNull();
    // Only its new words have a Hindi, so its samples are the English ones.
    expect(await said("payments", "advance_link_v1")).toMatchObject({
      approved: true,
      en: { body: "Pay Rs. 5,000 now." },
      hi: { body: "अभी Rs. 5,000 दें।" },
      hi_approved: true,
    });

    await run("UPDATE message_template_texts SET status = 'awaiting' WHERE name LIKE 'recall_notice%'");
    await reworded("recall_notice_v2", "passed");
    expect((await flow("recall")).messages).toMatchObject([{ approved: true, hi_approved: true }]);
    expect((await flows()).find(({ id }) => id === "recall")?.awaiting).toBe(0);
  });

  it("gives a message ops wrote by its name, its words before WhatsApp has passed them too", async () => {
    const id = await added();
    await run(
      `UPDATE flow_versions SET definition = json_replace(definition, (SELECT fullkey || '.template'
         FROM json_each(definition, '$.steps') WHERE value ->> '$.id' = 'nudge'), ?1) WHERE flow_id = 'after'`,
      id,
    );
    const read = async () => (await flow("after")).messages.find(({ template }) => template === id);
    const awaiting = async () => (await flows()).find((each) => each.id === "after")?.awaiting;
    const said = {
      name: "Pick another day",
      consent: "whatsapp_launches",
      en: { body: expect.stringMatching(/^Hi Rohit, sorry this day went\./) as string, stop: "Stop these messages" },
      hi: { body: expect.stringMatching(/^नमस्ते Rohit/) as string },
    };
    expect(await read()).toMatchObject({ ...said, approved: false, hi_approved: false });
    expect(await awaiting()).toBe(1);
    await passAll(id);
    expect(await read()).toMatchObject({ ...said, approved: true, hi_approved: true });
    expect(await awaiting()).toBe(0);
    expect((await flow("fit")).messages.map(({ name }) => name).filter((name) => name !== null)).toEqual([]);
  });

  it("refuses a flow there is not", async () => {
    expect((await request(ops, "/api/flows/nothing")).status).toBe(404);
  });

  it("is Growth's and a Care manager's to read, and no one else's", async () => {
    await listStaff("growth@maneman.in", ["growth:view:national"]);
    await listStaff("care-manager@maneman.in", ["clients_care:manage:national"]);
    await listStaff("care-agent@maneman.in", ["clients_care:act:national"]);
    await listStaff("finance@maneman.in", ["money:view:national"]);
    await enforce();
    for (const [email, status] of [
      ["growth@maneman.in", 200],
      ["care-manager@maneman.in", 200],
      ["care-agent@maneman.in", 403],
      ["finance@maneman.in", 403],
    ] as const) {
      const paths = ["/api/flows", "/api/flows/tryon", "/api/flow-messages", "/api/flows/after/calls/ring/words"];
      for (const path of paths) {
        expect([path, (await request(opsAs(person(email)), path)).status]).toEqual([path, status]);
      }
    }
    for (const path of ["/api/flow-messages", "/api/flow-messages/copy", "/api/flows/after/calls/ring/words/approve"]) {
      const refused = await post(opsAs(person("care-manager@maneman.in")), path, {});
      expect([path, refused.status]).toEqual([path, 403]);
    }
    for (const act of ["draft", "discard", "publish", "switch"]) {
      const refused = await post(opsAs(person("care-manager@maneman.in")), `/api/flows/after/${act}`, {});
      expect([act, refused.status]).toEqual([act, 403]);
    }
  });
});
