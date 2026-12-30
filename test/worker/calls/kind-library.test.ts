// The library files a kind of call uses (src/domain/calls/kind-library.ts): picked, approved, too long together, and
// never retired from under it, whoever is first. Every name and word is made up, and the simulation's chance is seeded.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  approveCallKind,
  changeCallKind,
  discardCallKind,
  goBackCallKind,
  type KindGiven,
} from "../../../src/domain/calls/call-kind-changes.ts";
import { restoreCallKind, retireCallKind } from "../../../src/domain/calls/call-kind-record.ts";
import { callKind, newestOf } from "../../../src/domain/calls/call-kinds.ts";
import { kindsByFile, tooLongTogether } from "../../../src/domain/calls/kind-library.ts";
import {
  addLibraryItem,
  replaceLibraryFile,
  restoreLibraryItem,
  retireLibraryItem,
  setLibraryItem,
} from "../../../src/domain/calls/library-changes.ts";
import { keepFile } from "../../../src/domain/calls/library-files.ts";
import { libraryItem, wholeLibraryItem } from "../../../src/domain/calls/library.ts";
import { filesNow } from "../../../src/domain/calls/keeping-agents.ts";
import { TEXT_AT_MOST, TEXT_TOGETHER_AT_MOST, type LibraryRole } from "../../../src/policy/library.ts";
import { markDatabase, NOW } from "../basics.ts";
import { beatenBy } from "../messages/own-message-fixtures.ts";

const NEHA = {
  actor: { kind: "staff", id: "neha.kapoor@maneman.test" } as const,
  requestId: "00000000-0000-4000-8000-000000000001",
  now: NOW,
};
const DEMO = "demo_booking";
const VISIT = "visit_reminder";
const WRITTEN: KindGiven = {
  opening_en: "Hello {{1}}, is now a good time?",
  opening_hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?",
  brief: "Find out what they want, then offer a day.",
  voice: "asha",
};

const fileOf = async (text: string): Promise<string> => {
  const bytes = new TextEncoder().encode(text);
  const kept = await keepFile(
    { db: env.DB, bucket: env.LIBRARY },
    { name: "notes.txt", bytes, by: NEHA.actor.id, now: NOW },
  );
  if (kept === null) throw new Error("the made up file was not kept");
  return kept.id;
};
const added = async (name: string, text = `${name} words.`, role: LibraryRole = "script"): Promise<string> => {
  const done = await addLibraryItem(env.DB, { name, role, text, file: await fileOf(text) }, NEHA);
  if (done.outcome !== "done") throw new Error(`not added: ${done.outcome}`);
  return done.id;
};
const over = async (id: string) => ({ id, revision: (await libraryItem(env.DB, id))?.revision ?? "" });
const retire = async (id: string) => (await retireLibraryItem(env.DB, await over(id), NEHA)).outcome;
const bringBack = async (id: string) => (await restoreLibraryItem(env.DB, await over(id), NEHA)).outcome;

const stands = async (id = DEMO) => {
  const kind = await callKind(env.DB, id);
  if (kind === null) throw new Error(`no kind ${id}`);
  return kind;
};
const seen = async (id: string) => {
  const kind = await stands(id);
  return { id, team: kind.team, revision: newestOf(kind).revision };
};
const change = async (given: KindGiven, id = DEMO) =>
  (await changeCallKind(env.DB, { ...(await seen(id)), given }, NEHA)).outcome;
const approve = async (id = DEMO) => (await approveCallKind(env.DB, await seen(id), NEHA)).outcome;
const using = async (item: string) => [...((await kindsByFile(env.DB)).using.get(item) ?? [])].sort();
/** On calls, using these files. */
const live = async (library: string[], id = DEMO) => {
  expect(await change({ ...WRITTEN, library }, id)).toBe("done");
  expect(await approve(id)).toBe("done");
};

beforeEach(async () => {
  await markDatabase();
});

describe("a file a kind picks", () => {
  it("reaches its calls only once the kind is approved, and its next text needs no approval of the kind", async () => {
    const tone = await added("Tone");
    await live([]);
    expect(await change({ library: [tone, tone] })).toBe("done");
    const waiting = await stands();
    expect([waiting.live?.shape.library, waiting.draft?.shape.library]).toEqual([[], [tone]]);
    expect(await approve()).toBe("done");
    const approved = await stands();
    expect(approved.live?.shape.library).toEqual([tone]);

    const next = { ...(await over(tone)), text: "New words.", file: await fileOf("New words.") };
    expect((await replaceLibraryFile({ db: env.DB, bucket: env.LIBRARY }, next, NEHA)).outcome).toBe("done");
    expect(await stands()).toEqual(approved);
    expect((await wholeLibraryItem(env.DB, tone))?.text).toBe("New words.");
  });

  it("is refused where it is not in the library, is retired, or is our own, which every kind has", async () => {
    const tone = await added("Tone");
    expect(await retire(tone)).toBe("done");
    for (const id of [tone, "library_none", "mane_man"]) expect(await change({ library: [id] })).toBe("files");
    expect((await stands()).draft?.shape.library).toEqual([]);
  });

  it("is none for a version kept before kinds had files", async () => {
    await env.DB.prepare("UPDATE call_kind_versions SET shape = json_remove(shape, '$.library')").run();
    expect((await stands()).draft?.shape.library).toEqual([]);
    expect(await change({ brief: "Ask one thing at a time." })).toBe("done");
  });
});

describe("a file a kind uses", () => {
  it("is not retired while a draft or the version on calls has it, and is once neither does", async () => {
    const tone = await added("Tone");
    await change({ library: [tone] }, VISIT);
    await live([tone]);
    expect(await using(tone)).toEqual([DEMO, VISIT]);
    expect(await retire(tone)).toBe("in_use");
    await change({ library: [] }, VISIT);
    await change({ library: [] });
    // Calls still go by the version that has it.
    expect(await using(tone)).toEqual([DEMO]);
    expect(await retire(tone)).toBe("in_use");
    expect(await approve()).toBe("done");
    expect(await retire(tone)).toBe("done");
  });

  it("is never both picked and retired at once", async () => {
    for (const isRetiredFirst of [true, false]) {
      const tone = await added(`Tone ${String(isRetiredFirst)}`);
      const [move, item] = [await seen(DEMO), await over(tone)];
      const acts = [
        () => retireLibraryItem(env.DB, item, NEHA),
        () => changeCallKind(env.DB, { ...move, given: { library: [tone] } }, NEHA),
      ];
      const outcomes = await Promise.all((isRetiredFirst ? acts : acts.reverse()).map((act) => act()));
      expect(outcomes.filter(({ outcome }) => outcome === "done")).toHaveLength(1);
      const isRetired = (await libraryItem(env.DB, tone))?.retired !== null;
      expect(await using(tone)).toEqual(isRetired ? [] : [DEMO]);
    }
  });

  it("is not picked where it was retired just before the pick was written, a draft there or none", async () => {
    for (const isLive of [false, true]) {
      if (isLive) await live([]);
      const tone = await added(`Tone ${String(isLive)}`);
      const [move, item] = [await seen(DEMO), await over(tone)];
      const late = beatenBy(() => retireLibraryItem(env.DB, item, NEHA));
      const { outcome } = await changeCallKind(late, { ...move, given: { library: [tone] } }, NEHA);
      expect(outcome).toBe("conflict");
      expect(await change({ library: [tone] })).toBe("files");
      expect(await using(tone)).toEqual([]);
    }
  });

  it("holds back the approval of a version gone back to, until it is brought back or taken out", async () => {
    const tone = await added("Tone");
    await live([tone]);
    await change({ library: [] });
    await approve();
    expect(await retire(tone)).toBe("done");
    expect((await goBackCallKind(env.DB, { ...(await seen(DEMO)), version: 1 }, NEHA)).outcome).toBe("done");
    // Another part is changed all the same.
    expect(await change({ low_below: 80 })).toBe("done");
    expect(await approve()).toBe("files");
    expect(await bringBack(tone)).toBe("done");
    expect(await approve()).toBe("done");
  });

  it("is brought back before a retired kind that calls by it is", async () => {
    const tone = await added("Tone");
    await live([tone]);
    const { id, team } = await seen(DEMO);
    expect((await retireCallKind(env.DB, { id, team }, NEHA)).outcome).toBe("done");
    expect(await retire(tone)).toBe("done");
    expect((await restoreCallKind(env.DB, { id, team }, NEHA)).outcome).toBe("files");
    expect((await stands()).retired).not.toBeNull();
    await bringBack(tone);
    expect((await restoreCallKind(env.DB, { id, team }, NEHA)).outcome).toBe("done");
  });
});

describe("a kind's files together", () => {
  it("are not approved over the most they may be, and the longest is named with how far over they are", async () => {
    const long = await added("Long", "a".repeat(TEXT_AT_MOST));
    const short = await added("Short", "b".repeat(TEXT_AT_MOST - 1));
    const tiny = await added("Tiny", "cc");
    expect(await tooLongTogether(env.DB, [long, short])).toBeNull();
    const all = [long, short, tiny];
    expect(await tooLongTogether(env.DB, all)).toEqual({
      over: 2 * TEXT_AT_MOST + 1 - TEXT_TOGETHER_AT_MOST,
      longest: { id: long, name: "Long" },
    });
    await change({ ...WRITTEN, library: all });
    expect(await approve()).toBe("files");
    await change({ library: [long, short] });
    expect(await approve()).toBe("done");
  });
});

describe("the brand tone", () => {
  const given = async (id: string) => {
    const [filesOf, { draft, live: onCalls }] = await Promise.all([filesNow(env.DB), stands(id)]);
    const shape = (draft ?? onCalls)?.shape;
    return shape === undefined ? [] : filesOf(shape).map((file) => file.id);
  };

  it("reaches every kind with no pick, once where one picked it, and none once it is retired", async () => {
    const tone = await added("How we speak", "Short turns.", "tone");
    await change({ library: [tone] }, VISIT);
    for (const id of [DEMO, VISIT, "calls_to_us"]) expect(await given(id)).toEqual([tone]);
    expect(await retire(tone)).toBe("done");
    for (const id of [DEMO, VISIT]) expect(await given(id)).toEqual([]);
  });

  it("is retired at once though calls go by a version that picked it, and brought back for every kind", async () => {
    const tone = await added("How we speak", "Short turns.", "tone");
    await live([tone]);
    expect(await using(tone)).toEqual([]);
    expect(await retire(tone)).toBe("done");
    expect(await given(DEMO)).toEqual([]);
    // The pick stops neither a change, its approval, nor the kind's return.
    expect(await change({ brief: "Ask one thing at a time." })).toBe("done");
    expect(await approve()).toBe("done");
    expect((await retireCallKind(env.DB, await seen(DEMO), NEHA)).outcome).toBe("done");
    expect((await restoreCallKind(env.DB, await seen(DEMO), NEHA)).outcome).toBe("done");
    expect(await bringBack(tone)).toBe("done");
    for (const id of [DEMO, VISIT]) expect(await given(id)).toEqual([tone]);
  });

  it("quiets the picks of a file that takes the role, which count again once it has another", async () => {
    const lines = await added("Lines");
    await live([lines]);
    const role = async (next: LibraryRole) =>
      (await setLibraryItem(env.DB, { ...(await over(lines)), role: next }, NEHA)).outcome;
    expect(await using(lines)).toEqual([DEMO]);
    expect(await role("tone")).toBe("done");
    expect(await using(lines)).toEqual([]);
    expect(await given(VISIT)).toEqual([lines]);
    // A change of the kind's files meanwhile, which is not shown the pick, leaves it.
    const other = await added("Other");
    expect(await change({ library: [other] })).toBe("done");
    expect(await role("script")).toBe("done");
    expect(await using(lines)).toEqual([DEMO]);
    expect((await given(DEMO)).toSorted()).toEqual([lines, other].toSorted());
    expect(await given(VISIT)).toEqual([]);
    expect(await retire(lines)).toBe("in_use");
  });

  it("counts in what a kind's files are together while it is in the library", async () => {
    const [one, two] = [await added("One", "a".repeat(TEXT_AT_MOST)), await added("Two", "b".repeat(TEXT_AT_MOST))];
    const tone = await added("How we speak", "Short turns.", "tone");
    expect(await tooLongTogether(env.DB, [one, two])).toMatchObject({ over: "Short turns.".length });
    expect(await tooLongTogether(env.DB, [one, two, tone])).toMatchObject({ over: "Short turns.".length });
    await retire(tone);
    expect(await tooLongTogether(env.DB, [one, two, tone])).toBeNull();
  });
});

/** A chance that gives the same run for the same seed. */
function seeded(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

describe("any order of picks, approvals and retirements", () => {
  it.each([1, 2, 3])("never leaves calls to go by a retired file: run %i", async (seed) => {
    const chance = seeded(seed);
    const files = [await added("One"), await added("Two"), await added("Three")];
    const kinds = [DEMO, VISIT];
    for (const id of kinds) await change(WRITTEN, id);
    let made = 0;
    for (let step = 0; step < 60; step += 1) {
      const id = kinds[chance(2)] ?? DEMO;
      const file = files[chance(3)] ?? "";
      const kind = await seen(id);
      const acts = [
        () => changeCallKind(env.DB, { ...kind, given: { library: files.filter(() => chance(2) === 0) } }, NEHA),
        () => approveCallKind(env.DB, kind, NEHA),
        async () => retireLibraryItem(env.DB, await over(file), NEHA),
        async () => restoreLibraryItem(env.DB, await over(file), NEHA),
        () => goBackCallKind(env.DB, { ...kind, version: 1 + chance(4) }, NEHA),
        () => discardCallKind(env.DB, kind, NEHA),
        () => retireCallKind(env.DB, kind, NEHA),
        () => restoreCallKind(env.DB, kind, NEHA),
      ];
      // Two at once, the second over what the first may have changed.
      const pair = [acts[chance(8)], acts[chance(8)]].flatMap((act) => (act === undefined ? [] : [act()]));
      made += (await Promise.all(pair)).filter(({ outcome }) => outcome === "done").length;

      const { results } = await env.DB.prepare("SELECT id FROM library_items WHERE retired_at IS NOT NULL").all<{
        id: string;
      }>();
      const gone = new Set(results.map((row) => row.id));
      for (const each of kinds) {
        const { retired, live: now } = await stands(each);
        if (retired === null) expect(now?.shape.library.filter((used) => gone.has(used)) ?? []).toEqual([]);
      }
    }
    expect(made).toBeGreaterThan(20);
  });
});
