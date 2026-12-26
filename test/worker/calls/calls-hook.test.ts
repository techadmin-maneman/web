// The calling provider's webhook (src/routes/hooks/calls.ts): what it posts only has a call of ours read back sooner.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { LINES } from "./two-providers.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c3";
const NOW = new Date("2026-10-05T06:00:00Z");
const TOKEN = "a-calling-token-of-thirty-two-characters";
const SETTINGS = { apiKey: "k", fromNumber: null, webhookToken: TOKEN, allowlist: [] };

let logs: ReturnType<typeof captureLogs>;
beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await insertPerson(PERSON, "+919810000064", "Karan Bhatia");
});

describe.each(LINES)("news of a call from %s", (_name, make) => {
  const line = make();
  const place = () => {
    const call = {
      reference: "call-1.1",
      kind: null,
      firstName: null,
      mobileE164: "+919810000064",
      language: "en",
      script: "Hello",
      asks: [],
      about: "",
    } as const;
    return line.provider.place(call);
  };
  async function post(body: string, token = TOKEN, settings: typeof SETTINGS | null = SETTINGS): Promise<number> {
    const app = appFor("local", fakeDependencies({ now: () => NOW, calling: line.provider }), { calling: settings });
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    return (await request(app, "/api/hooks/calls", { method: "POST", headers, body })).status;
  }
  const askAt = () => env.DB.prepare("SELECT state, ask_at, result FROM calls").first();

  beforeEach(async () => {
    await place();
    await env.DB.prepare(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, provider,
         provider_call_id, ask_at, created_at)
       VALUES ('call-1', ?1, 'credits', 'first', 2, 'placed', 1, 2, ?2, ?3, ?4, '2026-10-05T07:00:00.000Z', ?2)`,
    )
      .bind(PERSON, NOW.toISOString(), line.provider.name, line.idOf("call-1.1"))
      .run();
    line.ends("call-1.1", { result: "done", seconds: 20, note: "A private note" });
  });

  it("has the call read back now, twice as well as once, and takes nothing else it says", async () => {
    const said = JSON.stringify(line.posts("call-1.1"));
    expect([await post(said), await post(said)]).toEqual([204, 204]);
    expect(await askAt()).toEqual({ state: "placed", ask_at: NOW.toISOString(), result: null });
    expect(JSON.stringify(logs.lines())).not.toMatch(/private|9810000064/);
  });

  it("is refused with a wrong token, and not there until one is set", async () => {
    const said = JSON.stringify(line.posts("call-1.1"));
    expect(await post(said, "another-token-of-thirty-two-characters")).toBe(401);
    expect(await post(said, TOKEN, null)).toBe(404);
    expect(await askAt()).toMatchObject({ ask_at: "2026-10-05T07:00:00.000Z" });
    expect(JSON.stringify(logs.lines())).not.toContain(TOKEN);
  });

  it("is ignored where it cannot be read, or names no call of ours", async () => {
    expect([await post("{"), await post("[]"), await post('{"id":"x","bird":"x"}')]).toEqual([204, 204, 204]);
    expect(await askAt()).toMatchObject({ ask_at: "2026-10-05T07:00:00.000Z" });
  });
});
