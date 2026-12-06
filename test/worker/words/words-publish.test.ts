// Publishing the site's words (src/domain/words/publish.ts, src/routes/ops/words.ts, src/routes/public/site-words.ts;
// docs/decisions/0127-publishing-the-words.md): a publish keeps the site's changed lines as they stand, the site's
// build reads them, and each line says whether the site has its wording.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

let ops: App;
let site: App;

const HERO = "site:home/hero.sequence.2";
const REMINDER = "message:visit_reminder_v1";

interface Listed {
  words: { key: string; now: string; on_site: boolean | null }[];
  published: { lines: number } | null;
}

const post = (path: string, body?: unknown) =>
  request(ops, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const listed = async () => (await request(ops, "/api/words")).json<Listed>();
const onSite = async (key: string) => (await listed()).words.find((word) => word.key === key)?.on_site;
const siteWords = async () =>
  (await request(site, "/api/site-words")).json<{
    id: string | null;
    words: object;
    care_times: { opens: number; closes: number };
    one_visit_minutes: number;
  }>();

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  site = appFor("local", fakeDependencies(), {}, "public");
});

describe("publishing the site's words", () => {
  it("gives the site's build Care's times as ops set them in the console", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('care_times', ?1, 'ops@localhost', ?2)",
    )
      .bind(
        JSON.stringify({ opens: 630, closes: 1200, first_reply: 30, answered_by: 660, lead_alert: 5 }),
        NOW.toISOString(),
      )
      .run();
    expect((await siteWords()).care_times).toEqual({ opens: 630, closes: 1200 });
  });

  it("gives the site's build nothing before any publish", async () => {
    expect(await siteWords()).toMatchObject({ id: null, published_at: null, words: {} });
    // Care's times, which the site gives as its opening hours: the console's default, 9:30 am to 7 pm.
    expect((await siteWords()).care_times).toEqual({ opens: 570, closes: 1140 });
    expect((await listed()).published).toBeNull();
    expect(await onSite(HERO)).toBe(true);
  });

  it("keeps the site's changed lines as they stand, and nothing of the messages", async () => {
    expect((await post("/api/words", { key: HERO, text: "Fitted where you live." })).status).toBe(200);
    const reminder = "Hi {{1}}, see you tomorrow.\n{{2}}: {{3}}, {{4}}, with {{5}}.";
    expect((await post("/api/words", { key: REMINDER, text: reminder })).status).toBe(200);
    expect(await onSite(HERO)).toBe(false);
    expect(await onSite(REMINDER)).toBeNull();

    const published = await post("/api/words/publish");
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ published: { lines: 1 } });
    expect((await siteWords()).words).toEqual({ [HERO]: "Fitted where you live." });
    expect(await onSite(HERO)).toBe(true);

    const { results } = await env.DB.prepare(
      "SELECT action, detail FROM audit_log WHERE action = 'word.publish'",
    ).all();
    expect(results).toEqual([{ action: "word.publish", detail: JSON.stringify({ lines: 1 }) }]);
  });

  it("marks a line put back to the code's wording as off the site until the next publish", async () => {
    await post("/api/words", { key: HERO, text: "Fitted where you live." });
    await post("/api/words/publish");
    await post("/api/words", { key: HERO, text: null });
    expect(await onSite(HERO)).toBe(false);
    await post("/api/words/publish");
    expect((await siteWords()).words).toEqual({});
    expect(await onSite(HERO)).toBe(true);
  });

  // The site says its own visit lengths, whatever the console books a kind of visit for; the one visit's goes to its
  // build, though no line names it (docs/decisions/0346-the-sites-visit-lengths.md, decision 4).
  it("tells the site's build how long ops book a one visit for, and no other length", async () => {
    expect(Object.keys(await siteWords())).toEqual(["id", "published_at", "words", "care_times", "one_visit_minutes"]);
    expect((await siteWords()).one_visit_minutes).toBe(120);
  });

  it("gives the site's build the one visit's length as ops set it in the console", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('one_visit_minutes', '150', 'ops@localhost', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    expect((await siteWords()).one_visit_minutes).toBe(150);
  });
});
