// The kind of a flow's call, chosen and changed (src/domain/flows/call-words-in-flow.ts): the draft has it at once, with
// what that kind finds out, and nothing is published until its words are approved for it. All of it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callStanding, inFlow } from "../../../src/domain/flows/call-standing.ts";
import {
  approveCallWords,
  changeCallWords,
  discardCallWords,
  goBackCallWords,
} from "../../../src/domain/flows/call-words-in-flow.ts";
import { markOf } from "../../../src/domain/flows/draft-state.ts";
import { discardDraft, publishDraft, saveDraft } from "../../../src/domain/flows/drafts.ts";
import { kindsNow } from "../../../src/domain/flows/kinds-now.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition, type CallWords } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase, NOW } from "../basics.ts";
import { approve as approveKind } from "../calls/made-up-agents.ts";
import { changedDuring } from "./timed-pass.ts";

const AT = { flow: "after", step: "ring" };
const ASHA = { actor: { kind: "staff", id: "asha.nair@maneman.test" }, requestId: "made-up", now: NOW } as const;
const WANTS = { key: "wants", name: "Wants a demo", type: "yes_no" } as const;
const DAY = { key: "day", name: "Day that suits", type: "day" } as const;
const SERVICE = { key: "service", name: "Wants a service", type: "yes_no" } as const;
const DEMO: CallWords = {
  call_kind: "demo_booking",
  script: { en: "Hello {{1}}, is now a good time?", hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?" },
  asks: [],
  tries: 3,
  hours_apart: 2,
  longest: { days: 1 },
};
const DUE = { ...DEMO, call_kind: "service_due" };
const OTHER = { ...DEMO, script: { ...DEMO.script, en: "Hello {{1}}, a word?" } };
const DONE = { outcome: "done" };

const revision = async () => (await callStanding(env.DB, AT)).revision;
const change = async (words: CallWords, db = env.DB) =>
  changeCallWords(db, { ...AT, words, revision: await revision() }, ASHA);
const move = async () => ({ ...AT, revision: (await revision()) ?? "" });
const approve = async () => approveCallWords(env.DB, await move(), ASHA);
const discard = async () => discardCallWords(env.DB, await move(), ASHA);
const marked = async () => ({
  ...ASHA,
  id: "after",
  based_on: await markOf((await inFlow(env.DB, "after"))?.text ?? ""),
});
const publish = async () => publishDraft(env.DB, { ...(await marked()), others: {}, callsOn: true }, createLogger());
const faults = async () => {
  const came = await publish();
  return came.kind === "faults" ? came.faults : came.kind;
};
/** The call in the draft, or as it is published where there is none. */
const ring = async () => (await inFlow(env.DB, "after"))?.newest.steps.find(({ id }) => id === "ring");
const hasDraft = async () => (await inFlow(env.DB, "after"))?.liveAt === null;
const NEW_WORDS = { check: "new_words", step: "ring", standing: "draft" };
const GONE = { check: "answer_gone", step: "asked", call: "ring", answer: "wants", choice: null };

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await approveKind("demo_booking", { finds: [WANTS] });
  await approveKind("service_due", { finds: [SERVICE] });
  expect(await change(DEMO)).toEqual(DONE);
  expect(await approve()).toEqual(DONE);
  const row = await env.DB.prepare(
    "SELECT version, definition FROM flow_versions WHERE flow_id = 'after' ORDER BY version DESC LIMIT 1",
  ).first<{ version: number; definition: string }>();
  const flow = FlowDefinition.parse(JSON.parse(row?.definition ?? ""));
  const first = flow.steps[0]?.id ?? "";
  const steps = [
    { id: "ring", kind: "call", ...DEMO, asks: [WANTS], hours: { from: 10, to: 19 }, if_none: first, next: "asked" },
    {
      ...{ id: "asked", kind: "branch", otherwise: first },
      paths: [{ when: [{ step: "ring", answer: "wants", is: true }], next: first }],
    },
    ...flow.steps,
  ];
  await env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'after' AND version = ?2")
    .bind(JSON.stringify({ ...flow, steps }), row?.version ?? 0)
    .run();
});

describe("a call's kind in its flow", () => {
  it("is in the draft as it is changed, its words to be approved for it, and the branch it breaks is named", async () => {
    expect(await change(DUE)).toEqual(DONE);
    expect(await ring()).toMatchObject({ call_kind: "service_due", asks: [SERVICE], script: DEMO.script });
    expect(await callStanding(env.DB, AT)).toMatchObject({
      next: { words: { ...DUE, asks: [SERVICE] }, isDraft: true },
      leaves: "heard",
    });
    expect(await faults()).toEqual([NEW_WORDS, GONE]);
    expect(await approve()).toEqual(DONE);
    expect(await faults()).toEqual([GONE]);
  });

  it("goes back to the one before with no second approval, and no draft is left", async () => {
    await change(DUE);
    expect(await change(DEMO)).toEqual(DONE);
    expect([await ring(), await hasDraft()]).toMatchObject([{ call_kind: "demo_booking", asks: [WANTS] }, false]);
    expect((await callStanding(env.DB, AT)).next).toBeNull();
  });

  it("goes with the words discarded, the ones approved before them standing in the draft", async () => {
    await change(DUE);
    expect(await discard()).toEqual(DONE);
    expect([await ring(), await hasDraft()]).toMatchObject([{ call_kind: "demo_booking" }, false]);
    await change(OTHER);
    await approve();
    await change({ ...OTHER, call_kind: "service_due" });
    expect(await callStanding(env.DB, AT)).toMatchObject({ next: { isDraft: true }, leaves: "waiting" });
    expect(await discard()).toEqual(DONE);
    expect(await ring()).toMatchObject({ call_kind: "demo_booking", script: OTHER.script });
    expect(await publish()).toEqual({ kind: "done" });
  });

  it("is put in the draft again where the whole draft was discarded, and its words were not", async () => {
    await change(DUE);
    expect(await discardDraft(env.DB, await marked())).toEqual({ kind: "done" });
    expect([await ring(), await hasDraft()]).toMatchObject([{ call_kind: "demo_booking" }, false]);
    expect(await change(DUE)).toEqual(DONE);
    expect([await ring(), await hasDraft()]).toMatchObject([{ call_kind: "service_due" }, true]);
    expect(await callStanding(env.DB, AT)).toMatchObject({ next: { words: { call_kind: "service_due" } } });
  });

  it("changes with neither half where the flow, or the kind, changes at the same moment", async () => {
    const both = async (sql: string) => {
      const db = changedDuring(() => env.DB.prepare(sql).run());
      const came = await change(DUE, db);
      return [came, await ring(), (await callStanding(env.DB, AT)).next];
    };
    const moved = "UPDATE flow_versions SET definition = definition || ' ' WHERE flow_id = 'after'";
    const retired = "UPDATE call_kinds SET retired_at = '2026-10-05', retired_by = 'neha' WHERE id = 'service_due'";
    for (const sql of [moved, retired])
      expect(await both(sql)).toMatchObject([{ outcome: "conflict" }, { call_kind: "demo_booking" }, null]);
  });

  it("is none that is retired, never approved or not there", async () => {
    await env.DB.prepare(
      "UPDATE call_kinds SET retired_at = ?1, retired_by = 'asha.nair@maneman.test' WHERE id = 'service_due'",
    )
      .bind(NOW.toISOString())
      .run();
    for (const kind of ["service_due", "no_such_kind"]) {
      const why = { at: "call_kind", why: "gone" };
      expect(await change({ ...DEMO, call_kind: kind })).toEqual({ outcome: "wrong", why });
    }
    expect(await ring()).toMatchObject({ call_kind: "demo_booking" });
  });

  it("is changed with its words, by no other edit of the flow", async () => {
    const edit = await marked();
    const flow = (await inFlow(env.DB, "after"))?.newest;
    if (flow === undefined) throw new Error("no flow");
    const saved = (call_kind: string | undefined) => {
      const steps = flow.steps.map((step) => (step.id === "ring" ? { ...step, call_kind } : step));
      return saveDraft(env.DB, { ...edit, definition: { ...flow, steps } });
    };
    for (const kind of ["service_due", undefined]) {
      const came = await saved(kind);
      expect(came.kind === "refused" && came.problems).toContain("ring has a kind its words were not written for");
    }
  });

  it("is never the one that answers our line, approved though it is", async () => {
    await approveKind("calls_to_us");
    expect(await change({ ...OTHER, call_kind: "calls_to_us" })).toMatchObject({
      outcome: "wrong",
      why: { at: "call_kind", why: "gone" },
    });
    const kinds = await kindsNow(env.DB);
    expect([kinds.has("demo_booking"), kinds.has("calls_to_us")]).toEqual([true, false]);
  });

  it("is not published as the one that answers our line, however the draft came by it", async () => {
    await approveKind("calls_to_us", { finds: [WANTS] });
    await change(OTHER);
    await approve();
    await env.DB.prepare(
      `UPDATE flow_versions SET definition = json_set(definition, '$.steps[0].call_kind', 'calls_to_us')
       WHERE flow_id = 'after' AND published_at IS NULL`,
    ).run();
    expect(await ring()).toMatchObject({ call_kind: "calls_to_us" });
    expect(await faults()).toContainEqual({ check: "no_kind", step: "ring" });
    expect(await hasDraft()).toBe(true);
  });

  it("has to be chosen before the flow is published, once for all it asks", async () => {
    await env.DB.prepare(
      `UPDATE flow_versions SET definition = json_remove(definition, '$.steps[0].call_kind') WHERE flow_id = 'after'`,
    ).run();
    expect(await change({ ...OTHER, call_kind: undefined, asks: [] })).toEqual(DONE);
    expect(await approve()).toMatchObject({ outcome: "refused", why: "asks" });
    expect(await change({ ...OTHER, call_kind: undefined, asks: [WANTS] })).toEqual(DONE);
    expect(await approve()).toEqual(DONE);
    expect(await faults()).toEqual([{ check: "no_kind", step: "ring" }]);
    expect(await change(OTHER)).toEqual(DONE);
    expect(await approve()).toEqual(DONE);
    expect(await publish()).toEqual({ kind: "done" });
  });
});

describe("a kind that gains an answer", () => {
  beforeEach(() => approveKind("demo_booking", { finds: [WANTS, DAY] }));

  it("changes nothing of the flow by itself, and is in the next draft", async () => {
    expect((await callStanding(env.DB, AT)).going?.words.asks).toEqual([WANTS, DAY]);
    expect(await ring()).toMatchObject({ asks: [WANTS] });
    await change(OTHER);
    await approve();
    expect(await ring()).toMatchObject({ asks: [WANTS, DAY] });
    expect(await publish()).toEqual({ kind: "done" });
  });

  it("leaves no draft of a flow ops made where an edit of it was undone", async () => {
    await env.DB.prepare("UPDATE flows SET made_at = ?1 WHERE id = 'after'").bind(NOW.toISOString()).run();
    const flow = (await inFlow(env.DB, "after"))?.newest;
    const late = async (hours: number) => {
      const steps = (flow?.steps ?? []).map((step) =>
        step.id === "ring" ? { ...step, hours: { from: 10, to: hours } } : step,
      );
      return saveDraft(env.DB, { ...(await marked()), definition: FlowDefinition.parse({ ...flow, steps }) });
    };
    expect(await late(18)).toMatchObject({ kind: "done" });
    expect(await hasDraft()).toBe(true);
    expect(await late(19)).toMatchObject({ kind: "done" });
    expect(await hasDraft()).toBe(false);
  });

  it("is found out by words gone back to, whatever they were approved beside", async () => {
    await change(OTHER);
    await approve();
    await publish();
    const { going, revision: newest } = await callStanding(env.DB, AT);
    const back = { ...AT, revision: newest ?? "", going: going?.revision ?? "" };
    expect(await goBackCallWords(env.DB, back, ASHA)).toEqual(DONE);
    expect(await ring()).toMatchObject({ script: DEMO.script, asks: [WANTS, DAY] });
  });
});

/** The same numbers for the same seed, each from 0 to below `most`. */
function drawnBy(seed: number) {
  let state = seed;
  return (most: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 16) % most;
  };
}

describe("whatever is done, in any order", () => {
  it.each([1, 2, 3, 4])(
    "a call's words and its flow are of one kind, and none is published amiss (%i)",
    async (seed) => {
      const draw = drawnBy(seed);
      const kinds = new Map([
        ["demo_booking", [WANTS]],
        ["service_due", [SERVICE]],
      ] as [string, (typeof WANTS | typeof SERVICE | typeof DAY)[]][]);
      const done: string[] = [];
      const acts: Record<string, () => Promise<unknown>> = {
        words: () => change({ ...DEMO, call_kind: draw(2) === 0 ? "demo_booking" : "service_due", tries: 1 + draw(3) }),
        approve: async () => ((await revision()) === null ? null : approve()),
        discard: async () => ((await callStanding(env.DB, AT)).next === null ? null : discard()),
        discard_all: async () => ((await hasDraft()) ? discardDraft(env.DB, await marked()) : null),
        gains: async () => {
          const kind = draw(2) === 0 ? "demo_booking" : "service_due";
          const finds = kind === "demo_booking" ? [WANTS, DAY] : [SERVICE, DAY];
          await approveKind(kind, { finds });
          kinds.set(kind, finds);
        },
        publish: async () => {
          const waiting = await hasDraft();
          const before = await callStanding(env.DB, AT);
          const at = await ring();
          const came = await publish();
          if (!waiting || came.kind !== "done") return;
          // It went only with its words approved, and of the one kind that finds out what its branch asks.
          expect([before.next?.isDraft ?? false, at?.kind === "call" && at.call_kind]).toEqual([false, "demo_booking"]);
          expect(await hasDraft()).toBe(false);
        },
      };
      const names = Object.keys(acts);
      // A whole draft discarded leaves its call's words waiting: the two are one again once those are moved.
      let isApart = false;
      for (let step = 0; step < 24; step += 1) {
        const name = names[draw(names.length)] ?? "words";
        done.push(name);
        const came = (await acts[name]?.()) as { readonly kind?: string; readonly outcome?: string } | null | undefined;
        if (name === "discard_all") isApart ||= came?.kind === "done";
        else if (came?.outcome === "done") isApart = false;
        const [drawn, { going, next }] = [await ring(), await callStanding(env.DB, AT)];
        if (drawn?.kind !== "call") throw new Error(`no call after ${done.join(", ")}`);
        const words = (next ?? going)?.words;
        if (isApart) continue;
        expect(drawn.call_kind, done.join(", ")).toBe(words?.call_kind);
        // What it says goes in the flow once it is approved, and no sooner.
        if (next?.isDraft !== true)
          expect([drawn.script, drawn.tries], done.join(", ")).toEqual([words?.script, words?.tries]);
        // Its copy is of its own kind's answers, though that kind may have gained one since the draft was last written.
        const asked = kinds.get(drawn.call_kind ?? "") ?? [];
        expect(asked.slice(0, drawn.asks.length), done.join(", ")).toEqual(drawn.asks);
        expect(words?.asks, done.join(", ")).toEqual(asked);
      }
      // Wherever that left it, the right kind, approved, can be published.
      expect(await change({ ...DEMO, script: { ...DEMO.script, en: "Hello {{1}}, one last thing?" } })).toEqual(DONE);
      expect(await approve()).toEqual(DONE);
      expect([await hasDraft(), await publish(), await hasDraft()]).toEqual([true, { kind: "done" }, false]);
    },
  );
});
