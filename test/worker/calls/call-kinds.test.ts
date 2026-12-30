// The kinds of call (src/domain/calls/call-kinds.ts), changed and approved a version at a time, with two people at once,
// a write that fails and an answer that is lost. Every name and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  approveCallKind,
  changeCallKind,
  discardCallKind,
  goBackCallKind,
  type KindGiven,
} from "../../../src/domain/calls/call-kind-changes.ts";
import { addCallKind, restoreCallKind, retireCallKind } from "../../../src/domain/calls/call-kind-record.ts";
import { callKind, listCallKinds, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { flowsUsing } from "../../../src/domain/calls/kind-uses.ts";
import { changesBetween, missingFrom, type Team } from "../../../src/policy/call-kinds.ts";
import { markDatabase, NOW } from "../basics.ts";
import { beatenBy } from "../messages/own-message-fixtures.ts";

const by = (who: string) => ({
  actor: { kind: "staff", id: `${who}@team.test` } as const,
  requestId: `req-${who}`,
  now: NOW,
});
const ASHA = by("asha");
const ARJUN = by("arjun");
const DEMO = "demo_booking";
const WRITTEN: KindGiven = {
  opening_en: "Hello {{1}}, is now a good time?",
  opening_hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?",
  brief: "Find out what they want, then offer a day.",
  voice: "asha",
};

async function stands(id = DEMO) {
  const kind = await callKind(env.DB, id);
  if (kind === null) throw new Error(`no kind ${id}`);
  return kind;
}
/** The kind as someone reads it before a move: its team, and its newest version's revision. */
const seen = async (id = DEMO) => {
  const kind = await stands(id);
  return { id, team: kind.team, revision: newestOf(kind).revision };
};
const change = async (given: KindGiven, id = DEMO, who = ASHA) =>
  changeCallKind(env.DB, { ...(await seen(id)), given }, who);
const approve = async (id = DEMO, who = ASHA) => approveCallKind(env.DB, await seen(id), who);
const live = async (id = DEMO) => {
  expect((await change(WRITTEN, id)).outcome).toBe("done");
  expect(await approve(id)).toEqual({ outcome: "done" });
};
const audited = async () =>
  (
    await env.DB.prepare("SELECT action, actor FROM audit_log WHERE action LIKE 'call_kind.%' ORDER BY at, rowid").all<{
      action: string;
      actor: string;
    }>()
  ).results.map(({ action, actor }) => `${action.slice(10)} ${actor.split("@")[0] ?? ""}`);

/** A flow whose step that rings names a kind, with a branch on `asks` of it; in force unless it is a draft. */
async function flowUsing(
  kind: string,
  { id = "winter", isDraft = false, asks = [] }: { id?: string; isDraft?: boolean; asks?: object[] } = {},
) {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES (?1, ?2, 90, 1, 0, '{}') ON CONFLICT (id) DO NOTHING",
    ).bind(id, `Flow ${id}`),
    env.DB.prepare(
      `INSERT INTO flow_versions (flow_id, version, definition, live_at)
       SELECT ?1, COALESCE(max(version), 0) + 1, ?2, ?3 FROM flow_versions WHERE flow_id = ?1`,
    ).bind(
      id,
      JSON.stringify({
        steps: [
          { id: "ring", kind: "call", call_kind: kind },
          { id: "which", kind: "branch", paths: [{ when: asks.map((ask) => ({ step: "ring", ...ask })) }] },
        ],
      }),
      isDraft ? null : NOW.toISOString(),
    ),
  ]);
}

beforeEach(async () => {
  await markDatabase();
});

describe("the kinds that come ready", () => {
  it("are five, with their teams, answers and details, and no brief or opening line", async () => {
    const kinds = await listCallKinds(env.DB);
    expect(kinds.map(({ name, team }) => [name, team])).toEqual([
      ["Demo booking", "growth"],
      ["Visit reminder", "care"],
      ["Check after a fit", "care"],
      ["Service due", "care"],
      ["Calls to us", "care"],
    ]);
    for (const { live: approved, draft, team } of kinds) {
      expect(approved).toBeNull();
      expect(draft?.set).toBeNull();
      const shape = draft?.shape;
      if (shape === undefined) throw new Error("no draft");
      expect([shape.brief, shape.opening_en, shape.opening_hi, shape.team]).toEqual(["", "", "", team]);
      expect(shape.finds.length).toBeGreaterThan(0);
      expect(shape.told.length).toBeGreaterThan(0);
      expect(missingFrom(shape)).toEqual(["brief", "opening_en", "opening_hi"]);
      expect(shape).toMatchObject({ voice: "sia", model: "model_1" });
    }
  });

  it("have no opening line that cannot be read without a name, saved or approved", async () => {
    const why = { at: "opening_en", why: "needs_name" };
    expect(await change({ ...WRITTEN, opening_en: "Am I speaking with {{1}}?" })).toEqual({ outcome: "wrong", why });
    await change(WRITTEN);
    await env.DB.prepare(
      "UPDATE call_kind_versions SET shape = json_set(shape, '$.opening_en', 'Is this {{1}}?') WHERE kind_id = ?1",
    )
      .bind(DEMO)
      .run();
    expect(await approve()).toEqual({ outcome: "wrong", why });
  });

  it("are not approved while anything is missing, which is named", async () => {
    expect(await approve()).toEqual({
      outcome: "missing",
      parts: ["brief", "opening_en", "opening_hi"],
    });
    await change({ ...WRITTEN, opening_hi: "" });
    expect(await approve()).toEqual({ outcome: "missing", parts: ["opening_hi"] });
    expect((await stands()).live).toBeNull();
  });
});

describe("a kind changed", () => {
  it("waits as a draft while calls go by the approved one, until the draft is approved", async () => {
    await live();
    expect((await change({ brief: "Ask one thing at a time." })).outcome).toBe("done");
    expect((await change({ low_below: 80 })).outcome).toBe("done");
    const waiting = await stands();
    expect(waiting.live).toMatchObject({ version: 1, shape: { brief: WRITTEN.brief, low_below: 70 } });
    expect(waiting.draft).toMatchObject({ version: 2, shape: { brief: "Ask one thing at a time.", low_below: 80 } });
    expect(await approve(DEMO, ARJUN)).toEqual({ outcome: "done" });
    const after = await stands();
    expect(after.draft).toBeNull();
    expect(after.live).toMatchObject({ version: 2, approved: { by: ARJUN.actor.id, at: NOW.toISOString() } });
    // The version before is still there, as it was, for the calls that ran on it.
    expect(after.versions.at(-1)?.shape).toEqual(waiting.live?.shape);
    expect(await audited()).toEqual(["set asha", "approve asha", "set asha", "set asha", "approve arjun"]);
  });

  it("back at what calls go by leaves no draft", async () => {
    await live();
    await change({ brief: "Ask one thing at a time." });
    expect((await change({ brief: WRITTEN.brief })).outcome).toBe("done");
    expect((await stands()).draft).toBeNull();
  });

  it("saved as it already reads stays as it was, with no draft and no entry", async () => {
    await live();
    const before = await stands();
    const entries = await audited();
    expect(await change({ brief: ` ${WRITTEN.brief ?? ""} `, voice: "asha" })).toEqual({ outcome: "done" });
    expect(await stands()).toEqual(before);
    expect(await audited()).toEqual(entries);
  });

  it("keeps an answer's key by any name, so what flows and past calls hold of it is still its own", async () => {
    await live();
    const { shape } = newestOf(await stands());
    const [first, ...rest] = shape.finds;
    if (first === undefined) throw new Error("no answers");
    await change({
      finds: [{ ...first, name: "Would like a demo" }, ...rest, { key: null, name: "Asked about", type: "words" }],
    });
    const now = newestOf(await stands()).shape;
    expect(now.finds[0]).toEqual({ ...first, name: "Would like a demo" });
    expect(now.finds.at(-1)?.key).toBe("asked_about");
    expect((await change({ finds: [{ ...first, key: "made_up" }] })).outcome).toBe("unknown_key");
  });

  it("is refused a price or English in the Hindi, and is kept as it was", async () => {
    expect(await change({ brief: "Say Rs. 500." })).toEqual({ outcome: "wrong", why: { at: "brief", why: "price" } });
    expect(await change({ opening_hi: "Is this a good time?" })).toMatchObject({ outcome: "wrong" });
    expect((await stands()).draft?.set).toBeNull();
    expect(await audited()).toEqual([]);
  });

  it("goes to its new team only once the team it has approves it", async () => {
    await live();
    await change({ team: "care" });
    expect((await stands()).team).toBe("growth");
    expect(await approve()).toEqual({ outcome: "done" });
    expect((await stands()).team).toBe("care");
  });
});

describe("two people at one kind", () => {
  it("have the first save stand, and the second refused", async () => {
    const both = await seen();
    expect((await changeCallKind(env.DB, { ...both, given: { brief: "Arjun’s." } }, ARJUN)).outcome).toBe("done");
    expect((await changeCallKind(env.DB, { ...both, given: { brief: "Asha’s." } }, ASHA)).outcome).toBe("conflict");
    expect((await stands()).draft).toMatchObject({ shape: { brief: "Arjun’s." }, set: { by: ARJUN.actor.id } });
  });

  it.each([
    ["over a draft", false],
    ["over an approved version", true],
  ])("save at the same instant %s: one is kept, the other refused", async (_, isLive) => {
    if (isLive) await live();
    const at = await seen();
    const late = beatenBy(() => changeCallKind(env.DB, { ...at, given: { brief: "Arjun’s." } }, ARJUN));
    expect((await changeCallKind(late, { ...at, given: { brief: "Asha’s." } }, ASHA)).outcome).toBe("conflict");
    expect((await stands()).draft?.shape.brief).toBe("Arjun’s.");
    expect((await audited()).at(-1)).toBe("set arjun");
  });

  it("approve nothing they have not read", async () => {
    await change(WRITTEN);
    const read = await seen();
    const late = beatenBy(() => changeCallKind(env.DB, { ...read, given: { brief: "Arjun’s." } }, ARJUN));
    expect((await approveCallKind(late, read, ASHA)).outcome).toBe("conflict");
    expect((await approveCallKind(env.DB, read, ASHA)).outcome).toBe("conflict");
    expect((await stands()).live).toBeNull();
  });

  it("approve at once: the first counts, with their name", async () => {
    await change(WRITTEN);
    const read = await seen();
    const late = beatenBy(() => approveCallKind(env.DB, read, ARJUN));
    expect((await approveCallKind(late, read, ASHA)).outcome).toBe("conflict");
    expect((await stands()).live?.approved?.by).toBe(ARJUN.actor.id);
    expect(await audited()).toEqual(["set asha", "approve arjun"]);
  });

  it("change nothing of a kind that went to another team since they were let in", async () => {
    await live();
    await change({ team: "care" });
    const read = await seen();
    const late = beatenBy(() => approveCallKind(env.DB, read, ARJUN));
    expect((await changeCallKind(late, { ...read, given: { brief: "Asha’s." } }, ASHA)).outcome).toBe("conflict");
    const team: Team = "growth";
    expect((await changeCallKind(env.DB, { ...(await seen()), team, given: { brief: "A" } }, ASHA)).outcome).toBe(
      "conflict",
    );
    expect((await retireCallKind(env.DB, { id: DEMO, team }, ASHA)).outcome).toBe("conflict");
  });

  it.each([
    ["retired", "UPDATE call_kinds SET retired_by = 'arjun@team.test', retired_at = '2026-01-01' WHERE id = ?1"],
    ["given to another team", "UPDATE call_kinds SET team = 'care' WHERE id = ?1"],
  ])("change, approve and discard nothing of a kind %s at the same instant", async (_, taken) => {
    await live();
    await change({ brief: "Arjun’s." }, DEMO, ARJUN);
    const read = await seen();
    const { live: approved, draft } = await stands();
    const entries = await audited();
    const late = beatenBy(() => env.DB.prepare(taken).bind(DEMO).run());
    for (const move of [
      () => changeCallKind(late, { ...read, given: { brief: "Asha’s." } }, ASHA),
      () => approveCallKind(late, read, ASHA),
      () => discardCallKind(late, read, ASHA),
    ]) {
      expect((await move()).outcome).toBe("conflict");
      await env.DB.prepare("UPDATE call_kinds SET team = 'growth', retired_by = NULL, retired_at = NULL").run();
    }
    expect(await stands()).toMatchObject({ live: approved, draft });
    expect(await audited()).toEqual(entries);
  });
});

describe("a write that goes wrong", () => {
  /** The database, failing the last statement of a batch: D1 then keeps none of it. */
  const failing = new Proxy(env.DB, {
    get(db, key) {
      if (key !== "batch") {
        const held = Reflect.get(db, key, db) as unknown;
        return typeof held === "function" ? (held.bind(db) as unknown) : held;
      }
      return (statements: D1PreparedStatement[]) =>
        db.batch([...statements, db.prepare("INSERT INTO call_kinds (id) VALUES (NULL)")]);
    },
  });

  it("half way leaves the kind as it was, and no entry", async () => {
    await change(WRITTEN);
    const before = await stands();
    const read = await seen();
    await expect(changeCallKind(failing, { ...read, given: { brief: "Another." } }, ASHA)).rejects.toThrow();
    await expect(approveCallKind(failing, read, ASHA)).rejects.toThrow();
    await expect(
      addCallKind(failing, { name: "Winter offer", team: "growth", copyFrom: null }, ASHA),
    ).rejects.toThrow();
    expect(await stands()).toEqual(before);
    expect(await listCallKinds(env.DB)).toHaveLength(5);
    expect(await audited()).toEqual(["set asha"]);
  });

  it("whose answer is lost is not made twice by the same press again", async () => {
    await change(WRITTEN);
    const read = await seen();
    expect((await approveCallKind(env.DB, read, ASHA)).outcome).toBe("done");
    expect((await approveCallKind(env.DB, read, ASHA)).outcome).toBe("conflict");
    expect((await stands()).versions).toHaveLength(1);
    expect((await stands()).live?.approved?.by).toBe(ASHA.actor.id);
  });
});

describe("a draft let go, and an older version used again", () => {
  it("leaves the approved version as it is", async () => {
    await live();
    await change({ brief: "Another." });
    expect(await discardCallKind(env.DB, await seen(), ASHA)).toEqual({ outcome: "done" });
    expect(await stands()).toMatchObject({ draft: null, live: { version: 1, shape: { brief: WRITTEN.brief } } });
    expect((await audited()).at(-1)).toBe("discard asha");
  });

  it("is not let go before any was approved", async () => {
    expect(await discardCallKind(env.DB, await seen(), ASHA)).toEqual({ outcome: "nothing" });
  });

  it("comes back as a draft in place of any there, to be approved", async () => {
    await live();
    await change({ brief: "The second." });
    await approve();
    await change({ brief: "A draft." });
    const back = async (version: number) => goBackCallKind(env.DB, { ...(await seen()), version }, ASHA);
    expect(await back(2)).toEqual({ outcome: "nothing" });
    expect(await back(9)).toEqual({ outcome: "nothing" });
    expect(await back(1)).toEqual({ outcome: "done" });
    expect(await stands()).toMatchObject({
      live: { version: 2, shape: { brief: "The second." } },
      draft: { version: 3, shape: { brief: WRITTEN.brief } },
    });
  });
});

describe("a kind added", () => {
  it("begins as every kind does, last in the list, not approved", async () => {
    const answer = await addCallKind(env.DB, { name: " Winter offer ", team: "growth", copyFrom: null }, ASHA);
    if (answer.outcome !== "added") throw new Error(answer.outcome);
    const kinds = await listCallKinds(env.DB);
    expect(kinds.at(-1)).toMatchObject({ id: answer.id, name: "Winter offer", team: "growth", live: null });
    expect(kinds.at(-1)?.draft?.shape).toMatchObject({ told: ["first_name", "language"], finds: [] });
  });

  it("copies another as it now reads, for the team it is given", async () => {
    await live();
    await change({ brief: "The draft’s." });
    const answer = await addCallKind(env.DB, { name: "Winter offer", team: "care", copyFrom: DEMO }, ASHA);
    if (answer.outcome !== "added") throw new Error(answer.outcome);
    const copied = await stands(answer.id);
    expect(copied).toMatchObject({
      team: "care",
      live: null,
      draft: { shape: { brief: "The draft’s.", team: "care" } },
    });
  });

  it("is refused a name another has, however it is typed, at the same instant too", async () => {
    const winter = { name: "Winter offer", team: "growth", copyFrom: null } as const;
    expect(await addCallKind(env.DB, { ...winter, name: "service DUE" }, ASHA)).toEqual({
      outcome: "refused",
      why: "twice",
    });
    const late = beatenBy(() => addCallKind(env.DB, winter, ARJUN));
    expect(await addCallKind(late, { ...winter, name: "winter offer" }, ASHA)).toEqual({
      outcome: "refused",
      why: "twice",
    });
    expect(await listCallKinds(env.DB)).toHaveLength(6);
    expect(await audited()).toEqual(["add arjun"]);
    expect(await addCallKind(env.DB, { ...winter, name: "Another", copyFrom: "none" }, ASHA)).toEqual({
      outcome: "no_copy",
    });
  });
});

describe("a kind and the flows that use it", () => {
  const retire = async (id = DEMO) => retireCallKind(env.DB, { id, team: (await stands(id)).team }, ASHA);
  const winter = { id: "winter", name: "Flow winter" };

  it("is used by none of the flows as they stand today", async () => {
    for (const { id } of await listCallKinds(env.DB)) expect(await flowsUsing(env.DB, id)).toEqual([]);
  });

  it("is retired where none uses it, changes no more, and comes back as it was", async () => {
    await live();
    const before = await stands();
    expect(await retire()).toEqual({ outcome: "done" });
    expect((await stands()).retired).toEqual({ by: ASHA.actor.id, at: NOW.toISOString() });
    expect((await change({ brief: "Another." })).outcome).toBe("retired");
    expect((await approve()).outcome).toBe("retired");
    expect((await retire()).outcome).toBe("conflict");
    expect(await restoreCallKind(env.DB, { id: DEMO, team: "care" }, ASHA)).toEqual({ outcome: "conflict" });
    expect(await restoreCallKind(env.DB, { id: DEMO, team: "growth" }, ASHA)).toEqual({ outcome: "done" });
    expect(await restoreCallKind(env.DB, { id: DEMO, team: "growth" }, ASHA)).toEqual({ outcome: "conflict" });
    expect(await stands()).toEqual(before);
    expect((await audited()).slice(-2)).toEqual(["retire asha", "restore asha"]);
  });

  it.each([false, true])("is not retired while a flow uses it (in its draft: %s)", async (isDraft) => {
    await flowUsing(DEMO, { isDraft });
    expect(await retire()).toEqual({ outcome: "in_use", flows: [winter] });
    expect((await stands()).retired).toBeNull();
  });

  it("is not retired where a flow came to use it at the same instant", async () => {
    const late = beatenBy(() => flowUsing(DEMO));
    expect(await retireCallKind(late, { id: DEMO, team: "growth" }, ASHA)).toEqual({
      outcome: "in_use",
      flows: [winter],
    });
  });

  it("is free of a flow that used it in a version before the one in force", async () => {
    await flowUsing(DEMO);
    await flowUsing("visit_reminder");
    expect(await flowsUsing(env.DB, DEMO)).toEqual([]);
    expect(await flowsUsing(env.DB, "visit_reminder")).toEqual([winter]);
  });

  it("that answers our line is never retired", async () => {
    expect(await retire("calls_to_us")).toEqual({ outcome: "answers_our_line" });
  });

  it("loses no answer or choice a flow branches on: approval is refused, and the flow named", async () => {
    await live();
    await flowUsing(DEMO, {
      asks: [
        { answer: "wants_demo", is: true },
        { answer: "holds_back", is: "Family" },
      ],
    });
    const { finds } = newestOf(await stands()).shape;
    const without = (key: string) => finds.filter((find) => find.key !== key);
    const refused = { outcome: "in_use", flows: [winter] };

    await change({ finds: without("wants_demo") });
    expect(await approve()).toEqual(refused);
    await change({
      finds: finds.map((find) =>
        find.key === "wants_demo" ? { key: find.key, name: find.name, type: "words" as const } : find,
      ),
    });
    expect(await approve()).toEqual(refused);
    await change({
      finds: finds.map((find) =>
        find.type === "one_of" ? { ...find, options: find.options.filter((choice) => choice !== "Family") } : find,
      ),
    });
    expect(await approve()).toEqual(refused);
    // What no branch reads may go, and so may a name.
    await change({
      finds: without("asked").map((find) =>
        find.type === "one_of"
          ? { ...find, options: find.options.filter((choice) => choice !== "Price") }
          : { ...find, name: `${find.name} now` },
      ),
    });
    expect(await approve()).toEqual({ outcome: "done" });
  });

  it("is not approved where a flow came to branch on what goes at the same instant", async () => {
    await live();
    const { finds } = newestOf(await stands()).shape;
    await change({ finds: finds.filter(({ key }) => key !== "wants_demo") });
    const late = beatenBy(() => flowUsing(DEMO, { asks: [{ answer: "wants_demo", known: true }] }));
    expect((await approveCallKind(late, await seen(), ASHA)).outcome).toBe("conflict");
    expect((await stands()).live?.version).toBe(1);
  });
});

describe("many people, in any order", () => {
  /** A made-up order of steps, the same for the same seed (mulberry32). */
  const random = (seed: number) => {
    let state = seed;
    return () => {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  };

  it.each([1, 2, 3, 4])("keep every rule of a kind's versions (seed %i)", async (seed) => {
    const next = random(seed);
    const pick = <Each>(of: readonly Each[]): Each => of[Math.floor(next() * of.length)] as Each;
    /** Every approved version as it was when it was approved. */
    const approvedAs = new Map<number, string>();
    await change(WRITTEN);
    let read = await seen();
    for (let step = 0; step < 60; step += 1) {
      // Some act on what they read a while ago.
      if (next() < 0.7) read = await seen();
      const who = pick([ASHA, ARJUN]);
      const before = await stands();
      const done = await pick([
        () => changeCallKind(env.DB, { ...read, given: { ...WRITTEN, brief: `Brief ${String(step)}.` } }, who),
        () => changeCallKind(env.DB, { ...read, given: { ...WRITTEN, brief: `Brief ${String(step)}.` } }, who),
        () => changeCallKind(env.DB, { ...read, given: { ...WRITTEN, brief: `Brief ${String(step)}.` } }, who),
        () => changeCallKind(env.DB, { ...read, given: { low_below: pick([60, 70, 80]) } }, who),
        () => changeCallKind(env.DB, { ...read, given: { team: pick(["growth", "care"] as const) } }, who),
        () => changeCallKind(env.DB, { ...read, given: { opening_hi: "" } }, who),
        () => approveCallKind(env.DB, read, who),
        () => approveCallKind(env.DB, read, who),
        () => approveCallKind(env.DB, read, who),
        () => approveCallKind(env.DB, read, who),
        () => discardCallKind(env.DB, read, who),
        () => goBackCallKind(env.DB, { ...read, version: pick([1, 2, 3]) }, who),
        () => retireCallKind(env.DB, read, who),
        () => restoreCallKind(env.DB, read, who),
        () => restoreCallKind(env.DB, read, who),
        () => restoreCallKind(env.DB, read, who),
      ])();
      const after = await stands();
      if (done.outcome !== "done") expect(after).toEqual(before);
      const [newest, ...older] = after.versions;
      expect(older.every(({ approved }) => approved !== null)).toBe(true);
      expect(after.versions.map(({ version }) => version)).toEqual(after.versions.map((_, at, all) => all.length - at));
      if (before.live !== null) expect(after.live).not.toBeNull();
      if (after.live !== null) {
        expect(missingFrom(after.live.shape)).toEqual([]);
        expect(after.team).toBe(after.live.shape.team);
      }
      if (after.live !== null && after.draft !== null) {
        expect(newest).toEqual(after.draft);
        expect(changesBetween(after.live.shape, after.draft.shape)).not.toEqual([]);
      }
      for (const { version, approved, shape } of after.versions) {
        if (approved === null) continue;
        const as = JSON.stringify({ approved, shape });
        expect(approvedAs.get(version) ?? as).toBe(as);
        approvedAs.set(version, as);
      }
    }
    // The run came to something: versions were approved, over and over.
    expect(approvedAs.size).toBeGreaterThan(1);
  });
});

describe("the answer that says a call worked", () => {
  const kept = () =>
    env.DB.prepare("SELECT worked ->> '$.key' AS k FROM call_kind_versions WHERE kind_id = ?1 ORDER BY version DESC")
      .bind(DEMO)
      .first("k");

  it("comes with a kind that came ready, and is its version's own once approved", async () => {
    expect((await stands()).draft?.shape.worked).toEqual({ key: "wants_demo", is: "true" });
    expect((await stands("service_due")).draft?.shape.worked).toBeNull();
    await live();
    expect(await kept()).toBe("wants_demo");
  });

  it("is never in the shape, which the release before this one reads whole and refuses with a key it does not know", async () => {
    await live();
    await change({ worked: null });
    await change({ worked: { key: "wants_demo", is: "false" }, brief: "Ask if they want a demo." });
    const { results } = await env.DB.prepare(
      "SELECT DISTINCT p.key FROM call_kind_versions v, json_each(v.shape) p",
    ).all<{
      key: string;
    }>();
    expect(results.map(({ key }) => key).toSorted()).toEqual(
      [
        ...["brief", "books", "finds", "library", "low_below", "model", "never"],
        ...["opening_en", "opening_hi", "scorecard", "team", "told", "voice"],
      ].toSorted(),
    );
  });

  it("is none once a release that does not know of it took out the answer it names", async () => {
    await env.DB.prepare(
      "UPDATE call_kind_versions SET shape = json_set(shape, '$.finds', json('[]')) WHERE kind_id = ?1",
    )
      .bind(DEMO)
      .run();
    expect((await stands()).draft?.shape.worked).toBeNull();
  });

  it("stays unset once somebody takes it off", async () => {
    expect((await change({ worked: null })).outcome).toBe("done");
    expect((await stands()).draft?.shape.worked).toBeNull();
    await live();
    expect(await kept()).toBeNull();
  });

  it("goes with the answer it names", async () => {
    const finds = newestOf(await stands()).shape.finds.filter(({ key }) => key !== "wants_demo");
    expect((await change({ finds })).outcome).toBe("done");
    expect((await stands()).draft?.shape.worked).toBeNull();
  });
});

describe("a kind that books a demo and moves a visit", () => {
  const kept = () =>
    env.DB.prepare(
      "SELECT shape ->> '$.books' AS books, moves_too FROM call_kind_versions WHERE kind_id = ?1 ORDER BY version DESC",
    )
      .bind(DEMO)
      .first();

  it("is kept as one that books a demo, with a mark beside it, in a draft and in a version made of one", async () => {
    expect((await change({ books: "both" })).outcome).toBe("done");
    expect((await stands()).draft?.shape.books).toBe("both");
    expect(await kept()).toEqual({ books: "demo", moves_too: 1 });
    await live();
    await change({ brief: "Ask when suits them." });
    expect(newestOf(await stands()).shape.books).toBe("both");
    await change({ books: "move" });
    expect(await kept()).toEqual({ books: "move", moves_too: 0 });
  });

  it.each(["none", "move"])("is one no more once a release that does not know of it says %s", async (books) => {
    await change({ books: "both" });
    await env.DB.prepare("UPDATE call_kind_versions SET shape = json_set(shape, '$.books', ?2) WHERE kind_id = ?1")
      .bind(DEMO, books)
      .run();
    expect((await stands()).draft?.shape.books).toBe(books);
  });
});
