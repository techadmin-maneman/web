// How a kind's agent stands (src/domain/calls/agent-standing.ts), as the console's routes say it, with a provider made
// up. Every name and word is invented.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callKind } from "../../../src/domain/calls/call-kinds.ts";
import { checkAgents } from "../../../src/domain/calls/checking-agents.ts";
import { keepAgents } from "../../../src/domain/calls/keeping-agents.ts";
import type { App } from "../../../src/http/context.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { agentOf } from "../../../src/policy/call-agents.ts";
import { CALL_RULES } from "../../../src/policy/call-rules.ts";
import { pagesOf } from "../../../src/policy/library.ts";
import type { AgentKeeper, Edited } from "../../../src/providers/calling/agents.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, person } from "../ops/staff-fixtures.ts";
import { aFileTooLong, approve, madeUpAgents, TOO_LONG } from "./made-up-agents.ts";

const NEHA = "neha.kapoor@maneman.test";
const ARJUN = "arjun.rao@maneman.test";
const DEMO = "demo_booking";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

interface Agent {
  readonly state: string;
  readonly waits: boolean;
  readonly synced: string | null;
  readonly fault: { why: string; too_long: object | null; again: boolean; since: string } | null;
  readonly changed_outside: { found: string; put_back: string | null; parts: object[] } | null;
}

let line: ReturnType<typeof madeUpAgents>;
const consoleOf = (
  email: string,
  { now = NOW, callAgents = line.keeper }: { now?: Date; callAgents?: AgentKeeper | null } = {},
): App =>
  appFor(
    "local",
    fakeDependencies({
      access: { verify: () => Promise.resolve({ ok: true as const, identity: person(email) }) },
      callAgents,
      now: () => now,
    }),
    {},
    "ops",
  );
const agentIn = async (app: App): Promise<Agent | null> => {
  const response = await request(app, `/api/call-kinds/${DEMO}`);
  expect(response.status).toBe(200);
  return (await response.json<{ kind: { agent: Agent | null } }>()).kind.agent;
};
const agent = (now = NOW) => agentIn(consoleOf(NEHA, { now }));
const inTheList = async () => {
  const response = await request(consoleOf(NEHA), "/api/call-kinds");
  const { kinds } = await response.json<{ kinds: { id: string; agent: object | null }[] }>();
  return kinds.find(({ id }) => id === DEMO)?.agent;
};
const tryAgain = (email: string) =>
  request(consoleOf(email), `/api/call-kinds/${DEMO}/try-again`, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
  });
const keeping = (now: Date, keeper: AgentKeeper = line.keeper) => ({
  ...{ db: env.DB, keeper, budget: createCallBudget(40), now, log: createLogger() },
});
const keep = (now = NOW) => keepAgents(keeping(now));

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(NEHA, []);
  await holdRole(NEHA, "growth");
  await listStaff(ARJUN, []);
  await holdRole(ARJUN, "care_manager");
  await enforce();
  line = madeUpAgents();
  await aFileTooLong();
});

describe("how a kind's agent stands", () => {
  it("is nothing before the kind is approved, once it is retired, or while no provider is set up", async () => {
    expect([await agent(), await inTheList()]).toEqual([null, null]);
    await approve(DEMO);
    expect(await agentIn(consoleOf(NEHA, { callAgents: null }))).toBeNull();
    await env.DB.prepare("UPDATE call_kinds SET retired_by = 'x', retired_at = ?1").bind(NOW.toISOString()).run();
    expect(await agent()).toBeNull();
  });

  it("goes from getting ready to up to date, and is updating from an approval until its words are live", async () => {
    await approve(DEMO);
    expect(await agent()).toMatchObject({ state: "getting_ready", waits: true, synced: null });
    await keep();
    const upToDate = { state: "up_to_date", waits: false, synced: NOW.toISOString(), fault: null };
    expect(await agent()).toEqual({ ...upToDate, changed_outside: null });
    await approve(DEMO, { low_below: 30 });
    expect(await agent()).toMatchObject(upToDate);
    await approve(DEMO, { brief: "Another." });
    expect(await agent()).toMatchObject({ state: "updating", waits: false });
    expect(await inTheList()).toEqual({ state: "updating", why: null, changed_outside: false });
  });

  it("is told of in a flow by whether the calls of its kind wait", async () => {
    const waits = async (callAgents: AgentKeeper | null = line.keeper) => {
      const response = await request(consoleOf(NEHA, { callAgents }), "/api/flows/after");
      const { flow } = await response.json<{ flow: { call_kinds: { id: string; waits: boolean }[] } }>();
      return flow.call_kinds.find(({ id }) => id === DEMO)?.waits;
    };
    expect(await waits()).toBeUndefined();
    await approve(DEMO);
    expect([await waits(), await waits(null)]).toEqual([true, false]);
    await keep();
    expect(await waits()).toBe(false);
    await approve(DEMO, { brief: "Another." });
    expect(await waits()).toBe(false);
  });

  it("leaves a flow the name of a kind once it is retired, and offers it no more, nor ever our line's", async () => {
    const kinds = async () => {
      const response = await request(consoleOf(NEHA), "/api/flows/after");
      const { flow } = await response.json<{ flow: Record<"call_kinds" | "retired_kinds", { id: string }[]> }>();
      return [flow.call_kinds.map(({ id }) => id), flow.retired_kinds];
    };
    await approve(DEMO);
    await approve("calls_to_us");
    expect(await kinds()).toEqual([[DEMO], []]);
    await env.DB.prepare("UPDATE call_kinds SET retired_by = 'x', retired_at = ?2 WHERE id = ?1")
      .bind(DEMO, NOW.toISOString())
      .run();
    expect(await kinds()).toEqual([[], [{ id: DEMO, name: "Demo booking" }]]);
  });

  it("is updating as soon as a file of ours it uses changes", async () => {
    await approve(DEMO);
    await keep();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO library_items (id, name, name_key, role, revision, added_by, added_at, checked_at)
         VALUES ('voice', 'Voice', 'voice', 'tone', 'r', NULL, ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO library_versions (id, item_id, version, role, text, text_hash, set_at)
         VALUES ('voice-1', 'voice', 1, 'tone', 'Short turns.', 'h', ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    expect(await agent()).toMatchObject({ state: "updating" });
  });

  it("says since when the provider can't be reached, and comes right by itself", async () => {
    await approve(DEMO);
    line.fails = () => "unreachable";
    await keep();
    await keep(later(15));
    const fault = { why: "unreachable", too_long: null, since: NOW.toISOString() };
    expect(await agent()).toMatchObject({ state: "getting_ready", waits: true, fault });
    line.fails = () => null;
    await keep(later(30));
    expect(await agent()).toMatchObject({ state: "up_to_date", fault: null });
  });

  it("is not updated where its files are too long together, by how much and which is the longest, until they are changed", async () => {
    await approve(DEMO);
    await keep();
    await approve(DEMO, TOO_LONG);
    await keep();
    const held = await agent();
    expect(held).toMatchObject({ state: "not_updated", waits: false, fault: { why: "too_long" } });
    // The file is as long as all its words may be, so it is over by what the words are with nothing in the file.
    const live = (await callKind(env.DB, DEMO))?.live;
    if (!live) throw new Error("not approved");
    const file = { id: "too-long", own: 0, name: "Every question", role: "knowledge", text: "" } as const;
    const empty = agentOf(DEMO, live.shape, [file], CALL_RULES);
    if (empty.state !== "made") throw new Error(empty.state);
    const over = pagesOf(empty.spec.words.map((part) => ("text" in part ? part.text : "")).join(""));
    expect(held?.fault?.too_long).toEqual({ pages: over, longest: { id: file.id, name: file.name } });
    expect((await tryAgain(NEHA)).status).toBe(409);
    await approve(DEMO, { brief: "Short." });
    expect(await agent()).toMatchObject({ state: "updating", fault: null });
  });
});

describe("one the provider refused", () => {
  beforeEach(async () => {
    await approve(DEMO);
    await keep();
    await approve(DEMO, { brief: "Refused." });
    line.fails = (step) => (step === "save" ? "refused" : null);
    await keep(later(5));
  });

  it("stays not updated until somebody tries again, and says when it was refused last", async () => {
    const refusedAt = (at: Date, again: boolean) => ({
      why: "refused",
      too_long: null,
      again,
      since: at.toISOString(),
    });
    expect(await agent()).toMatchObject({ state: "not_updated", waits: false, fault: refusedAt(later(5), false) });
    expect(await inTheList()).toEqual({ state: "not_updated", why: "refused", changed_outside: false });
    expect(await keep(later(60))).toBeNull();
    expect((await tryAgain(NEHA)).status).toBe(200);
    expect(await agent()).toMatchObject({ state: "updating", fault: null });
    await keep(later(65));
    expect(await agent()).toMatchObject({ state: "not_updated", fault: refusedAt(later(65), true) });
    line.fails = () => null;
    await tryAgain(NEHA);
    await keep(later(70));
    expect(await agent()).toMatchObject({ state: "up_to_date" });
  });

  it("is of the words before once others are approved, and a refusal of those is a new one", async () => {
    await approve(DEMO, { brief: "Changed." });
    expect(await agent()).toMatchObject({ state: "updating", fault: null });
    await keep(later(20));
    expect(await agent()).toMatchObject({
      state: "not_updated",
      fault: { again: false, since: later(20).toISOString() },
    });
  });

  it("is tried again by its own team alone, once, and written down", async () => {
    expect((await tryAgain(ARJUN)).status).toBe(403);
    const both = await Promise.all([tryAgain(NEHA), tryAgain(NEHA)]);
    expect(both.map(({ status }) => status).toSorted()).toEqual([200, 409]);
    const { results } = await env.DB.prepare(
      "SELECT subject_id FROM audit_log WHERE action = 'call_kind.try_again'",
    ).all();
    expect(results).toEqual([{ subject_id: DEMO }]);
  });
});

describe("one changed at the provider", () => {
  const found = later(60);
  const words = (brief: string) => `# This kind of call\n\n${brief}\n\n# Visits on this call`;
  /** Found the next morning, and put back there and then, but where the provider is `down` as ours is made live. */
  const change = async (edits: readonly Edited[], isDown = false) => {
    await approve(DEMO);
    await keep();
    if (isDown) line.fails = (step) => (step === "live" ? "unreachable" : null);
    const edited = () => Promise.resolve({ state: "done" as const, value: edits });
    const checked = await checkAgents(keeping(found, { ...line.keeper, edited }));
    expect(checked).toEqual({ found: [{ kind: DEMO, found: "edited" }], left: isDown ? "unreachable" : null });
    line.fails = () => null;
  };

  it("says what each of our words was there, once, and when ours were put back", async () => {
    await change([
      { part: "a", now: "Hi {name}", ours: { part: "opening_en", text: "Hi {{1}}" } },
      { part: "b", now: "-", ours: { part: "words", text: words("Ask nothing.") } },
      { part: "c", now: "-", ours: { part: "words", text: words("Ask nothing.") } },
      { part: "d", now: "9" },
      { part: "e", now: "10" },
    ]);
    const parts = [
      { part: "opening_en", now: "Hi {{1}}" },
      { part: "brief", now: "Ask nothing." },
      { part: "other", now: "" },
    ];
    const changed = { found: found.toISOString(), put_back: found.toISOString(), parts };
    expect(await agent(later(70))).toMatchObject({ state: "up_to_date", waits: false, changed_outside: changed });
  });

  it("is told of until ours is back, and then for a week or until somebody changes the kind", async () => {
    await change([{ part: "b", now: "-", ours: { part: "words", text: words("Ask nothing.") } }], true);
    // Not up to date: calls may go by theirs.
    expect(await agent(found)).toMatchObject({ state: "updating", waits: false, changed_outside: { put_back: null } });
    expect(await inTheList()).toMatchObject({ state: "updating", changed_outside: true });
    const week = 7 * 24 * 60;
    expect((await agent(later(60 + week)))?.changed_outside).toMatchObject({ put_back: null });
    await env.DB.prepare("UPDATE call_agent_edits SET put_back_at = ?1").bind(later(61).toISOString()).run();
    expect((await agent(later(60 + week - 1)))?.changed_outside).not.toBeNull();
    expect((await agent(later(60 + week)))?.changed_outside).toBeNull();
    await approve(DEMO, {}, later(61));
    expect((await agent(later(62)))?.changed_outside).toBeNull();
    expect(await inTheList()).toMatchObject({ changed_outside: false });
  });

  it("is not one to look at in the list where none of our words were changed", async () => {
    await change([{ part: "d", now: "9" }]);
    expect((await agent(found))?.changed_outside).toMatchObject({ parts: [{ part: "other", now: "" }] });
    expect(await inTheList()).toMatchObject({ changed_outside: false });
  });
});
