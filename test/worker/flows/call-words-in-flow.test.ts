// A call's words approved, let go and taken back, with the flow's draft (src/domain/flows/call-words-in-flow.ts): what
// the draft then says, that it may be published, and that neither half lands without the other. All of it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callStanding, inFlow } from "../../../src/domain/flows/call-standing.ts";
import {
  approveCallWords,
  changeCallWords,
  discardCallWords,
  goBackCallWords,
} from "../../../src/domain/flows/call-words-in-flow.ts";
import { callsToApprove, callWordings, setCallWords } from "../../../src/domain/flows/call-wordings.ts";
import { markOf } from "../../../src/domain/flows/draft-state.ts";
import { publishDraft, saveDraft } from "../../../src/domain/flows/drafts.ts";
import { flowInFull } from "../../../src/domain/flows/flows.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition, type CallWords, type FlowStep } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { approve as approveKind } from "../calls/made-up-agents.ts";
import { changedDuring } from "./timed-pass.ts";
import { opsPublish } from "./edits.ts";

const AT = { flow: "after", step: "ring" };
const ASHA = { actor: { kind: "staff", id: "asha.nair@maneman.test" }, requestId: "made-up", now: NOW } as const;
const saying = (en: string, more: Partial<CallWords> = {}): CallWords => ({
  call_kind: "demo_booking",
  script: { en, hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?" },
  asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
  ...more,
});
const ONE = saying("Hello {{1}}, is now a good time?");
const TWO = saying("Hello {{1}}, a word?");
const THREE = saying("Hello {{1}}, two words?");

const newest = async () => {
  const { draft, approved } = await callWordings(env.DB, AT);
  return (draft ?? approved)?.revision ?? "";
};
const move = async () => ({ ...AT, revision: await newest() });
const write = async (words: CallWords) => {
  expect(await setCallWords(env.DB, { ...AT, words, revision: (await newest()) || null }, ASHA)).toEqual({
    outcome: "set",
  });
};
const approve = async () => approveCallWords(env.DB, await move(), ASHA);
const discard = async () => discardCallWords(env.DB, await move(), ASHA);
const goBack = async (going?: string) => {
  const heard = going ?? (await callStanding(env.DB, AT)).going?.revision ?? "";
  return goBackCallWords(env.DB, { ...(await move()), going: heard }, ASHA);
};
const change = async (words: CallWords) =>
  changeCallWords(env.DB, { ...AT, words, revision: (await newest()) || null }, ASHA);
const publish = () => opsPublish("after", (flow) => flow);

/** What the call says in the version in force, then in the draft; null without one. */
const said = async () => {
  const { results } = await env.DB.prepare(
    "SELECT definition, live_at FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 2",
  ).all<{ definition: string; live_at: string | null }>();
  const enOf = (row: { definition: string } | undefined) => {
    const steps = row === undefined ? [] : FlowDefinition.parse(JSON.parse(row.definition)).steps;
    return steps.flatMap((step) => (step.kind === "call" ? [step.script.en] : []))[0] ?? null;
  };
  return [enOf(results.find((row) => row.live_at !== null)), enOf(results.find((row) => row.live_at === null))];
};
const pending = async () => (await callWordings(env.DB, AT)).draft?.words.script.en ?? null;
/** What was entered after the first words were written and approved. */
const logged = async () =>
  (
    await env.DB.prepare(
      "SELECT action FROM audit_log WHERE action LIKE 'call_words.%' OR action LIKE 'flow.d%' ORDER BY rowid",
    ).all<{ action: string }>()
  ).results
    .slice(2)
    .map(({ action }) => action);

const DONE = { outcome: "done" };
const EN = { one: ONE.script.en, two: TWO.script.en };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await approveKind("demo_booking", { finds: ONE.asks });
  await write(ONE);
  expect(await approve()).toEqual(DONE);
  const row = await env.DB.prepare(
    "SELECT version, definition FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
  ).first<{ version: number; definition: string }>();
  const flow = FlowDefinition.parse(JSON.parse(row?.definition ?? ""));
  const first = flow.steps[0]?.id ?? "";
  const ring: FlowStep = {
    id: "ring",
    kind: "call",
    ...ONE,
    hours: { from: 10, to: 19 },
    if_none: first,
    next: first,
  };
  await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'after' AND version = ?2")
    .bind(JSON.stringify({ ...flow, steps: [ring, ...flow.steps] }), row?.version ?? 0)
    .run();
});

describe("a call's words in its flow", () => {
  it("are in the draft once approved, heard once it is published", async () => {
    await write(TWO);
    expect(await said()).toEqual([EN.one, null]);
    expect(await approve()).toEqual(DONE);
    expect(await said()).toEqual([EN.one, EN.two]);
    expect(await logged()).toEqual(["call_words.set", "call_words.approve", "flow.draft"]);
    await publish();
    expect(await said()).toEqual([EN.two, null]);
  });

  it("are told of by the flow until they are approved", async () => {
    const told = async () => (await callsToApprove(env.DB)).get("after") ?? new Set();
    expect(await told()).toEqual(new Set());
    await write(TWO);
    expect(await told()).toEqual(new Set(["ring"]));
    const flow = await flowInFull(env.DB, "after", { now: NOW, log: createLogger() });
    expect(flow?.calls_to_approve).toEqual(["ring"]);
    await approve();
    expect(await told()).toEqual(new Set());
  });

  it("hold back the flow's draft while new ones wait for a yes", async () => {
    await write(TWO);
    await approve();
    await write(THREE);
    const based_on = await markOf((await inFlow(env.DB, "after"))?.text ?? "");
    const publishing = await publishDraft(
      env.DB,
      { ...ASHA, id: "after", based_on, others: {}, callsOn: true },
      createLogger(),
    );
    expect(publishing).toMatchObject({
      kind: "faults",
      faults: [{ check: "new_words", step: "ring", standing: "draft" }],
    });
    expect(await said()).toEqual([EN.one, EN.two]);
  });

  it("let go before they are approved leave the flow as it is", async () => {
    await write(TWO);
    expect(await discard()).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([null, [EN.one, null]]);
    expect(await discard()).toEqual({ outcome: "nothing" });
  });

  it("let go before they are approved leave approved ones beneath them waiting in the draft", async () => {
    await write(TWO);
    await approve();
    await write(THREE);
    expect(await discard()).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([null, [EN.one, EN.two]]);
    expect((await callStanding(env.DB, AT)).next).toMatchObject({ words: TWO, isDraft: false });
    expect(await discard()).toEqual(DONE);
    expect(await said()).toEqual([EN.one, null]);
  });

  it("let go once approved go from the draft, which may still be published with those in force", async () => {
    await write(TWO);
    await approve();
    expect(await discard()).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([null, [EN.one, null]]);
    await write(THREE);
    await approve();
    await publish();
    expect(await said()).toEqual([THREE.script.en, null]);
  });

  it("go back to those before the ones in force with no second approval", async () => {
    expect(await goBack()).toEqual({ outcome: "nothing" });
    await write(TWO);
    await approve();
    await publish();
    await write(THREE);
    expect(await goBack()).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([null, [EN.two, EN.one]]);
    await publish();
    expect(await said()).toEqual([EN.one, null]);
  });

  it("do not go back from ones published since they were read", async () => {
    const read = (await callStanding(env.DB, AT)).going?.revision ?? "";
    await write(TWO);
    await approve();
    await publish();
    expect(await goBack(read)).toEqual({ outcome: "conflict" });
    expect(await said()).toEqual([EN.two, null]);
  });

  it("changed to ones approved before go straight into the draft", async () => {
    await write(TWO);
    await approve();
    await publish();
    await write(THREE);
    expect(await change(ONE)).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([null, [EN.two, EN.one]]);
    expect(await change(TWO)).toEqual(DONE);
    expect(await said()).toEqual([EN.two, null]);
    const before = await logged();
    expect(await change(TWO)).toEqual(DONE);
    expect(await logged()).toEqual(before);
    expect(await change(THREE)).toEqual(DONE);
    expect([await pending(), await said()]).toEqual([THREE.script.en, [EN.two, null]]);
  });

  it("are told as heard, waiting for a yes, waiting to be published, and heard before", async () => {
    const told = async () => {
      const { going, next, past } = await callStanding(env.DB, AT);
      const waits = next === null ? null : [next.words.script.en, next.isDraft];
      return [going?.words.script.en, waits, past.map(({ words }) => words.script.en)];
    };
    expect(await told()).toEqual([EN.one, null, [EN.one]]);
    await write(TWO);
    expect(await told()).toEqual([EN.one, [EN.two, true], [EN.one]]);
    await approve();
    expect(await told()).toEqual([EN.one, [EN.two, false], [EN.one]]);
    await publish();
    expect(await told()).toEqual([EN.two, null, [EN.two, EN.one]]);
    await goBack();
    expect(await told()).toEqual([EN.two, [EN.one, false], [EN.two, EN.one]]);
  });

  it("tell what discarding them leaves, and none can be where it would leave nothing", async () => {
    const leaves = async () => (await callStanding(env.DB, AT)).leaves;
    expect(await leaves()).toBeNull();
    await write(TWO);
    expect(await leaves()).toBe("heard");
    await approve();
    expect(await leaves()).toBe("heard");
    await write(THREE);
    expect(await leaves()).toBe("waiting");
    await env.DB.prepare("DELETE FROM call_wordings WHERE approved_at IS NOT NULL").run();
    expect(await leaves()).toBeNull();
    expect(await discard()).toEqual({ outcome: "nothing" });
  });

  it("keep those just left in History once the flow has gone back from them, and none that were never heard", async () => {
    const past = async () => (await callStanding(env.DB, AT)).past.map(({ words }) => words.script.en);
    await write(TWO);
    await approve();
    await publish();
    await goBack();
    await publish();
    expect(await past()).toEqual([EN.one, EN.two]);
    await write(THREE);
    await approve();
    expect(await discard()).toEqual(DONE);
    expect(await past()).toEqual([EN.one, EN.two]);
    expect(await goBack()).toEqual(DONE);
    expect(await said()).toEqual([EN.one, EN.two]);
  });

  /** The flow published by someone else, its draft as it stands. */
  const published = async () => {
    const based_on = await markOf((await inFlow(env.DB, "after"))?.text ?? "");
    expect(
      await publishDraft(env.DB, { ...ASHA, id: "after", based_on, others: {}, callsOn: true }, createLogger()),
    ).toEqual({
      kind: "done",
    });
  };

  it("published at the same moment are not told as let go, and no draft is begun", async () => {
    await write(TWO);
    await approve();
    const given = await move();
    const before = await logged();
    expect(await discardCallWords(changedDuring(published), given, ASHA)).toEqual({ outcome: "conflict" });
    expect([await said(), await logged()]).toEqual([[EN.two, null], before]);
  });

  it("are not gone back from where the flow's draft is published at the same moment", async () => {
    await write(TWO);
    await approve();
    await publish();
    const flow = await inFlow(env.DB, "after");
    if (flow === null) throw new Error("no flow");
    const steps = flow.newest.steps.map((step) =>
      step.kind === "call" ? { ...step, hours: { from: 11, to: 19 } } : step,
    );
    const edit = { ...ASHA, id: "after", based_on: await markOf(flow.text), definition: { ...flow.newest, steps } };
    expect(await saveDraft(env.DB, edit)).toEqual({ kind: "done" });
    const given = { ...(await move()), going: (await callStanding(env.DB, AT)).going?.revision ?? "" };
    expect(await goBackCallWords(changedDuring(published), given, ASHA)).toEqual({ outcome: "conflict" });
    expect(await said()).toEqual([EN.two, null]);
    expect(await logged()).not.toContain("call_words.back");
  });

  it("written over at the same moment stay, and no discard is entered", async () => {
    await write(TWO);
    const given = await move();
    const outcome = await discardCallWords(
      changedDuring(() => write(THREE)),
      given,
      ASHA,
    );
    expect(outcome).toEqual({ outcome: "conflict" });
    expect([await pending(), await said()]).toEqual([THREE.script.en, [EN.one, null]]);
    expect(await logged()).toEqual(["call_words.set", "call_words.set"]);
  });

  it("are not gone back from where someone discards the new ones at the same moment", async () => {
    await write(TWO);
    await approve();
    await publish();
    await write(THREE);
    const given = { ...(await move()), going: (await callStanding(env.DB, AT)).going?.revision ?? "" };
    expect(await goBackCallWords(changedDuring(discard), given, ASHA)).toEqual({ outcome: "conflict" });
    expect([await pending(), await said()]).toEqual([null, [EN.two, null]]);
    expect(await logged()).not.toContain("call_words.back");
  });

  it("put back to the approved ones at the same moment stay in the draft, and are not discarded", async () => {
    await write(TWO);
    await approve();
    await write(THREE);
    const given = await move();
    const putBack = changedDuring(() => change(TWO));
    expect(await discardCallWords(putBack, given, ASHA)).toEqual({ outcome: "conflict" });
    expect([await pending(), await said()]).toEqual([null, [EN.one, EN.two]]);
    expect(await logged()).not.toContain("call_words.discard");
  });

  describe("with a version a release brought over the flow's draft", () => {
    const release = () =>
      env.DB.prepare(
        `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
         SELECT flow_id, 99, ?1, engine, definition FROM flow_versions
         WHERE flow_id = 'after' AND live_at IS NOT NULL ORDER BY version DESC LIMIT 1`,
      )
        .bind(NOW.toISOString())
        .run();
    const waiting = async () => (await callStanding(env.DB, AT)).next?.words.script.en ?? null;

    it("are told as waiting in the draft, and discarded from it", async () => {
      await write(TWO);
      await approve();
      await release();
      expect(await waiting()).toBe(EN.two);
      await write(THREE);
      expect(await discard()).toEqual(DONE);
      expect(await waiting()).toBe(EN.two);
      expect(await discard()).toEqual(DONE);
      expect([await waiting(), await said()]).toEqual([null, [EN.one, null]]);
    });

    it("are approved into the draft, and gone back from", async () => {
      await write(TWO);
      await approve();
      await publish();
      await write(THREE);
      await approve();
      await release();
      expect(await goBack()).toEqual(DONE);
      expect(await said()).toEqual([EN.two, EN.one]);
      const four = saying("Hello {{1}}, three words?");
      await write(four);
      expect(await approve()).toEqual(DONE);
      expect(await said()).toEqual([EN.two, four.script.en]);
    });

    it("are not approved where it comes at the same moment", async () => {
      await write(TWO);
      await approve();
      await write(THREE);
      expect(await approveCallWords(changedDuring(release), await move(), ASHA)).toEqual({ outcome: "conflict" });
      expect([await pending(), await said()]).toEqual([THREE.script.en, [EN.one, EN.two]]);
    });
  });

  describe("with a step locked by its place", () => {
    const lock = (id: string) =>
      env.DB.prepare("UPDATE flows SET step_locks = ?1 WHERE id = 'after'")
        .bind(JSON.stringify({ [id]: "place" }))
        .run();
    const after = async () => (await inFlow(env.DB, "after"))?.live?.steps[1]?.id ?? "";

    it("are approved where the call is the one locked, their tries among them", async () => {
      await lock("ring");
      await write({ ...TWO, tries: 2 });
      expect(await approve()).toEqual(DONE);
      expect(await said()).toEqual([EN.one, EN.two]);
    });

    it("are approved where a later one is, unless they would change when it is come to", async () => {
      await lock(await after());
      await write({ ...TWO, tries: 2 });
      expect(await approve()).toMatchObject({ outcome: "refused", why: "held" });
      await write(TWO);
      expect(await approve()).toEqual(DONE);
    });
  });

  it("are refused by a wait of the flow in force that ends at night, and by a lock of their own first", async () => {
    const row = await inFlow(env.DB, "after");
    if (row === null) throw new Error("no flow");
    const steps = row.newest.steps.map((step) =>
      step.kind === "wait" && !("events" in step.until) ? { ...step, until: { ...step.until, at: "23:30" } } : step,
    );
    await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'after' AND definition = ?2")
      .bind(JSON.stringify({ ...row.newest, steps }), row.text)
      .run();
    await write({ ...TWO, tries: 2 });
    const night = expect.arrayContaining([expect.stringContaining("ends outside")]) as string[];
    expect(await approve()).toMatchObject({
      outcome: "refused",
      why: "draft",
      problems: night,
    });
    expect(await said()).toEqual([EN.one, null]);
    await env.DB.prepare("UPDATE flows SET step_locks = ?1 WHERE id = 'after'")
      .bind(JSON.stringify({ [steps[1]?.id ?? ""]: "place" }))
      .run();
    expect(await approve()).toMatchObject({
      outcome: "refused",
      why: "held",
      problems: night,
    });
  });

  it("with no kind are not approved where a branch reads an answer they no longer find out, or find out as another kind", async () => {
    const row = await inFlow(env.DB, "after");
    if (row === null) throw new Error("no flow");
    const [ring, ...rest] = row.newest.steps;
    const [next] = rest;
    if (ring?.kind !== "call" || next === undefined) throw new Error("no call");
    const asked: FlowStep = {
      id: "asked",
      kind: "branch",
      paths: [{ when: [{ step: "ring", answer: "wants", is: true }], next: next.id }],
      otherwise: next.id,
    };
    const flow = { ...row.newest, steps: [{ ...ring, call_kind: undefined, next: "asked" }, asked, ...rest] };
    await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'after' AND definition = ?2")
      .bind(JSON.stringify(flow), row.text)
      .run();
    for (const asks of [[], [{ key: "wants", name: "Wants a demo", type: "day" as const }]]) {
      await write(saying(TWO.script.en, { asks, call_kind: undefined }));
      expect(await approve()).toMatchObject({
        outcome: "refused",
        why: "asks",
        problems: [expect.stringContaining("wants")],
      });
      expect(await said()).toEqual([EN.one, null]);
    }
    await write(
      saying(TWO.script.en, { call_kind: undefined, asks: [{ key: "wants", name: "Wants to come", type: "yes_no" }] }),
    );
    expect(await approve()).toEqual(DONE);
  });

  describe("in a flow ops made, before its first publish", () => {
    const OWN = { flow: "theirs", step: "ring" };
    const END: FlowStep = { id: "end", kind: "end", outcome: "done" };
    const own = (words: CallWords) =>
      FlowDefinition.parse({
        ...{ starts: [{ event: "number_left", often: "every_time" }], only_for: [], leaves: [], falls: [] },
        steps: [{ id: "ring", kind: "call", ...words, hours: { from: 10, to: 19 }, if_none: "end", next: "end" }, END],
      });
    const mark = async () => markOf((await inFlow(env.DB, "theirs"))?.text ?? "");
    const draft = async (words: CallWords) =>
      saveDraft(env.DB, { ...ASHA, id: "theirs", based_on: await mark(), definition: own(words) });
    const newestOf = async () => (await callStanding(env.DB, OWN)).revision ?? "";
    const writes = async (words: CallWords) =>
      changeCallWords(env.DB, { ...OWN, words, revision: (await newestOf()) || null }, ASHA);
    const approves = async () => approveCallWords(env.DB, { ...OWN, revision: await newestOf() }, ASHA);
    const waiting = async () => {
      const { going, next, leaves } = await callStanding(env.DB, OWN);
      return [going, next?.words.script.en, next?.isDraft, leaves];
    };

    beforeEach(async () => {
      const values = [NOW.toISOString(), JSON.stringify({ ...own(ONE), steps: [END] })];
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at)
           VALUES ('theirs', 'Theirs', 90, 0, 0, '{}', ?1)`,
        ).bind(values[0]),
        env.DB.prepare("INSERT INTO flow_versions (flow_id, version, definition) VALUES ('theirs', 1, ?1)").bind(
          values[1],
        ),
      ]);
    });

    it("are said by its draft only once approved", async () => {
      const unheard = { kind: "refused", problems: ["ring has words no one approved"] };
      expect(await draft(ONE)).toEqual(unheard);
      await writes(ONE);
      expect(await draft(ONE)).toEqual(unheard);
      expect(await approves()).toEqual(DONE);
      expect(await draft(ONE)).toEqual({ kind: "done" });
      expect(await draft(TWO)).toEqual(unheard);
    });

    it("are changed, approved and let go in it, and heard once it is published", async () => {
      await writes(ONE);
      await approves();
      await draft(ONE);
      await writes(TWO);
      expect(await waiting()).toEqual([null, EN.two, true, "waiting"]);
      expect(await discardCallWords(env.DB, { ...OWN, revision: await newestOf() }, ASHA)).toEqual(DONE);
      expect(await waiting()).toEqual([null, EN.one, false, null]);
      await writes(TWO);
      expect(await approves()).toEqual(DONE);
      expect(await waiting()).toEqual([null, EN.two, false, null]);
      const publishing = { ...ASHA, id: "theirs", based_on: await mark(), others: {}, callsOn: true };
      expect(await publishDraft(env.DB, publishing, createLogger())).toEqual({ kind: "done" });
      expect((await callStanding(env.DB, OWN)).going?.words.script.en).toBe(EN.two);
      expect(await draft(TWO)).toEqual({ kind: "done" });
    });
  });

  it("tell every answer the call has had, each as it last was", async () => {
    const day = { key: "day", name: "Day that suits", type: "day" } as const;
    const renamed = { key: "wants", name: "Wants to come", type: "yes_no" } as const;
    for (const asks of [[renamed], [day]]) {
      await write(saying(TWO.script.en, { asks, call_kind: undefined }));
      await approve();
    }
    expect((await callStanding(env.DB, AT)).usedAsks).toEqual([renamed, day]);
  });

  it("go further back each time, and from the first on to those left", async () => {
    for (const words of [TWO, THREE]) {
      await write(words);
      await approve();
      await publish();
    }
    const heard: unknown[] = [];
    for (let time = 0; time < 3; time += 1) {
      expect(await goBack()).toEqual(DONE);
      await publish();
      heard.push((await said())[0]);
    }
    expect(heard).toEqual([EN.two, EN.one, THREE.script.en]);
  });

  it("are neither approved nor drafted where the flow is changed at the same moment", async () => {
    await write(TWO);
    const given = await move();
    const db = changedDuring(() =>
      env.DB.prepare(
        `INSERT INTO flow_versions (flow_id, version, definition) SELECT flow_id, version + 1, definition || ' '
         FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1`,
      ).run(),
    );
    expect(await approveCallWords(db, given, ASHA)).toEqual({ outcome: "conflict" });
    expect([await pending(), await said()]).toEqual([EN.two, [EN.one, EN.one]]);
    expect(await logged()).toEqual(["call_words.set"]);
  });

  it("changed since they were read are not approved, and none without its Hindi", async () => {
    await write(TWO);
    const read = await move();
    await write({ ...THREE, script: { ...THREE.script, hi: "" } });
    expect(await approveCallWords(env.DB, read, ASHA)).toEqual({ outcome: "conflict" });
    expect(await approve()).toEqual({ outcome: "language_missing" });
    expect(await said()).toEqual([EN.one, null]);
  });
});
