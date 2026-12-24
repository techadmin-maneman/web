// The call library kept right whatever happens at once or half way (src/domain/calls/library-changes.ts,
// library-files.ts), and our own item made again as the site, the areas and Settings change (library-own.ts). Every
// name and word is made up, and the simulation's chance is seeded.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addLibraryItem,
  checkLibraryItem,
  replaceLibraryFile,
  restoreLibraryItem,
  retireLibraryItem,
  setLibraryItem,
  useVersionAgain,
} from "../../../src/domain/calls/library-changes.ts";
import { deleteOldFiles, keepFile } from "../../../src/domain/calls/library-files.ts";
import { keepOwnItem } from "../../../src/domain/calls/library-own.ts";
import { libraryItem, wholeLibraryItem } from "../../../src/domain/calls/library.ts";
import type { AuditActor } from "../../../src/domain/platform/audit.ts";
import { COMMITTED } from "../../../src/domain/platform/ops-settings.ts";
import { DAY_MS, HOUR_MS } from "../../../src/lib/durations.ts";
import { LIBRARY_ROLES, TEXT_AT_MOST } from "../../../src/policy/library.ts";
import { markDatabase } from "../basics.ts";

const NOW = new Date("2026-03-02T06:00:00.000Z");
const store = { db: env.DB, bucket: env.LIBRARY };
const later = (ms: number) => new Date(NOW.getTime() + ms);
const by = (id: string, now = NOW) => ({
  actor: { kind: "staff", id } satisfies AuditActor,
  requestId: "00000000-0000-4000-8000-000000000001",
  now,
});
const NEHA = by("neha.kapoor@maneman.test");
const ARJUN = by("arjun.rao@maneman.test");

const fileOf = async (text: string, who = NEHA): Promise<string> => {
  const bytes = new TextEncoder().encode(text);
  const kept = await keepFile(store, { name: "notes.txt", bytes, by: who.actor.id, now: who.now });
  if (kept === null) throw new Error("the made up file was not kept");
  return kept.id;
};
const added = async (text: string, name = text): Promise<{ id: string; revision: string }> => {
  const given = { name, role: "knowledge", text, file: await fileOf(text) } as const;
  const done = await addLibraryItem(env.DB, given, NEHA);
  if (done.outcome !== "done") throw new Error(`not added: ${done.outcome}`);
  return { id: done.id, revision: await revisionOf(done.id) };
};
const revisionOf = async (id: string) => (await libraryItem(env.DB, id))?.revision ?? "";
const textOf = async (id: string) => (await wholeLibraryItem(env.DB, id))?.text ?? null;
const versionsOf = async (id: string) => (await wholeLibraryItem(env.DB, id))?.versions ?? [];
const objects = async () => (await env.LIBRARY.list()).objects.length;
const entries = async (action: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?1").bind(action).first<{ n: number }>())
    ?.n;

beforeEach(async () => {
  await markDatabase();
});

describe("two people at once", () => {
  it("replacing one file: the first stands, and the second is refused with nothing of theirs in use", async () => {
    const item = await added("First words.");
    const [one, other] = await Promise.all([fileOf("From Neha."), fileOf("From Arjun.", ARJUN)]);
    const outcomes = await Promise.all([
      replaceLibraryFile(store, { ...item, file: one, text: "From Neha." }, NEHA),
      replaceLibraryFile(store, { ...item, file: other, text: "From Arjun." }, ARJUN),
    ]);
    expect(outcomes.map(({ outcome }) => outcome).sort()).toEqual(["conflict", "done"]);
    const versions = await versionsOf(item.id);
    expect(versions.map(({ version, inUse }) => [version, inUse])).toEqual([
      [2, true],
      [1, false],
    ]);
    expect(await entries("library.replace")).toBe(1);
  });

  it("adding the same words: one item is made, and the other is told which", async () => {
    const files = await Promise.all([fileOf("Same words."), fileOf("Same words.", ARJUN)]);
    const [one, other] = await Promise.all([
      addLibraryItem(env.DB, { name: "One", role: "tone", text: "Same words.", file: files[0] }, NEHA),
      addLibraryItem(env.DB, { name: "Other", role: "tone", text: "Same words.", file: files[1] }, ARJUN),
    ]);
    const made = [one, other].find(({ outcome }) => outcome === "done");
    const told = [one, other].find(({ outcome }) => outcome === "twice");
    expect(told).toEqual({ outcome: "twice", item: made !== undefined && "id" in made ? made.id : null });
  });

  it("one retires what the other has open: their change is refused", async () => {
    const item = await added("Some words.");
    await retireLibraryItem(env.DB, item, ARJUN);
    const file = await fileOf("New words.");
    expect(await replaceLibraryFile(store, { ...item, file, text: "New words." }, NEHA)).toEqual({
      outcome: "not_changeable",
    });
  });
});

describe("an answer lost after the write", () => {
  it("is found done when the same file is sent again, and makes nothing twice", async () => {
    const given = { name: "Tone", role: "tone", text: "Be kind.", file: await fileOf("Be kind.") } as const;
    const first = await addLibraryItem(env.DB, given, NEHA);
    expect(await addLibraryItem(env.DB, given, NEHA)).toEqual(first);
    if (first.outcome !== "done") throw new Error("not added");
    const move = {
      id: first.id,
      revision: await revisionOf(first.id),
      text: "Be brief.",
      file: await fileOf("Be brief."),
    };
    expect(await replaceLibraryFile(store, move, NEHA)).toEqual(first);
    expect(await replaceLibraryFile(store, move, NEHA)).toEqual(first);
    expect(await versionsOf(first.id)).toHaveLength(2);
    expect([await entries("library.add"), await entries("library.replace")]).toEqual([1, 1]);
  });

  it("is not said done where the file is sent again as a price file, or under another name", async () => {
    const given = { name: "Rates", role: "knowledge", text: "Ask us.", file: await fileOf("Ask us.") } as const;
    const first = await addLibraryItem(env.DB, given, NEHA);
    const there = { outcome: "twice", item: first.outcome === "done" ? first.id : "" };
    expect(await addLibraryItem(env.DB, { ...given, role: "prices" }, NEHA)).toEqual(there);
    expect(await addLibraryItem(env.DB, { ...given, name: "Rate card" }, NEHA)).toEqual(there);
    expect(await addLibraryItem(env.DB, { ...given, name: " rates " }, NEHA)).toEqual(first);
  });
});

describe("words already in the library", () => {
  it("are told of only to whoever has a file of their own waiting", async () => {
    await added("Some words.");
    const guess = { name: "Guess", role: "tone", text: "Some words.", file: crypto.randomUUID() } as const;
    expect(await addLibraryItem(env.DB, guess, ARJUN)).toEqual({ outcome: "no_file" });
    const item = await added("Other words.");
    const over = { ...item, text: "Some words.", file: crypto.randomUUID() };
    expect(await replaceLibraryFile(store, over, ARJUN)).toEqual({ outcome: "no_file" });
  });

  it("go in again for the item in use only where its original is gone", async () => {
    const item = await added("Some words.");
    const move = { ...item, text: "Some words.", file: await fileOf("Some words.") };
    expect(await replaceLibraryFile(store, move, NEHA)).toEqual({ outcome: "twice", item: item.id });
    const first = (await versionsOf(item.id))[0]?.file?.id ?? "";
    await env.LIBRARY.delete(`files/${first}`);
    expect(await replaceLibraryFile(store, move, NEHA)).toEqual({ outcome: "done", id: item.id });
    expect((await versionsOf(item.id)).map(({ file }) => file?.id)).toEqual([move.file, first]);
  });
});

describe("two names that read alike", () => {
  it.each([
    ["Care guide", "Care  guide"],
    ["Care guide", "Care\u00a0guide"],
    ["Care guide", "Care guide\u200b"],
    ["\u00c9tude", "\u00e9tude"],
    ["देखभाल", "देखभाल\u200d"],
  ])("%j and %j are one", async (one, other) => {
    await added("One.", one);
    const item = await added("Another.");
    const given = { name: other, role: "tone", text: "Other.", file: await fileOf("Other.") } as const;
    expect(await addLibraryItem(env.DB, given, NEHA)).toEqual({ outcome: "wrong", why: "name.taken" });
    const renamed = await setLibraryItem(env.DB, { ...item, name: other }, NEHA);
    expect(renamed).toEqual({ outcome: "wrong", why: "name.taken" });
  });

  it("are none where nothing of one shows, or it turns the words after it round", async () => {
    const item = await added("Another.");
    for (const name of ["\u200b", "\u202eguide"]) {
      expect(await setLibraryItem(env.DB, { ...item, name }, NEHA)).toEqual({ outcome: "wrong", why: "name.empty" });
    }
  });
});

describe("a check that is refused", () => {
  it("is not in Activity", async () => {
    const item = await added("Some words.");
    await retireLibraryItem(env.DB, item, NEHA);
    const retired = { id: item.id, revision: await revisionOf(item.id) };
    expect(await checkLibraryItem(env.DB, retired, NEHA)).toEqual({ outcome: "not_changeable" });
    expect(await entries("library.check")).toBe(0);
  });
});

describe("a write that fails half way", () => {
  it("leaves the file in use as it was, and the one sent can be sent again", async () => {
    const item = await added("Old words.");
    const move = { ...item, text: "New words.", file: await fileOf("New words.") };
    await env.DB.prepare(
      `CREATE TRIGGER fails BEFORE INSERT ON audit_log WHEN NEW.action = 'library.replace'
       BEGIN SELECT RAISE(ABORT, 'a made up failure'); END`,
    ).run();
    await expect(replaceLibraryFile(store, move, NEHA)).rejects.toThrow("a made up failure");
    expect(await textOf(item.id)).toBe("Old words.");
    expect(await revisionOf(item.id)).toBe(item.revision);
    await env.DB.prepare("DROP TRIGGER fails").run();
    expect((await replaceLibraryFile(store, move, NEHA)).outcome).toBe("done");
    expect(await textOf(item.id)).toBe("New words.");
  });

  it("deletes a file kept with no item to hold it, within a day or so and not before", async () => {
    await fileOf("Never added.");
    await added("Added.");
    expect(await deleteOldFiles(store, later(DAY_MS - HOUR_MS))).toEqual({ untaken: 0, old: 0 });
    expect(await deleteOldFiles(store, later(DAY_MS + HOUR_MS))).toEqual({ untaken: 1, old: 0 });
    expect(await objects()).toBe(1);
  });
});

describe("an original", () => {
  it("is kept while in use, and for a year after it is replaced; its text stays", async () => {
    const item = await added("First.");
    await replaceLibraryFile(store, { ...item, text: "Second.", file: await fileOf("Second.") }, NEHA);
    expect(await deleteOldFiles(store, later(364 * DAY_MS))).toEqual({ untaken: 0, old: 0 });
    expect(await deleteOldFiles(store, later(366 * DAY_MS))).toEqual({ untaken: 0, old: 1 });
    expect((await versionsOf(item.id)).map(({ file }) => file?.kept)).toEqual([true, false]);
    const back = { id: item.id, revision: await revisionOf(item.id), version: 1, seesPrices: true };
    expect((await useVersionAgain(env.DB, back, NEHA)).outcome).toBe("done");
    expect(await textOf(item.id)).toBe("First.");
  });

  it("is kept for a year after its item is retired, unless it is brought back", async () => {
    const [kept, gone] = [await added("Brought back."), await added("Left out.")];
    for (const item of [kept, gone]) await retireLibraryItem(env.DB, item, NEHA);
    await restoreLibraryItem(env.DB, { id: kept.id, revision: await revisionOf(kept.id) }, NEHA);
    expect(await deleteOldFiles(store, later(366 * DAY_MS))).toEqual({ untaken: 0, old: 1 });
    expect((await versionsOf(kept.id))[0]?.file?.kept).toBe(true);
  });
});

describe("our own item", () => {
  const told: string[] = [];
  const make = (now = NOW, inputs = COMMITTED) =>
    keepOwnItem(env.DB, {
      inputs,
      now,
      alertOnce: ({ message }) => Promise.resolve(void told.push(message)),
      resolveAlert: () => Promise.resolve(void told.push("settled")),
    });
  const publish = (words: Record<string, string>, at: Date) =>
    env.DB.prepare(
      "INSERT INTO site_word_publishes (id, words, lines, published_by, published_at) VALUES (?1, ?2, 1, 'test', ?3)",
    )
      .bind(crypto.randomUUID(), JSON.stringify(words), at.toISOString())
      .run();
  const text = async () => (await textOf("mane_man")) ?? "";
  beforeEach(() => void told.splice(0));

  it("is made once, and again only when something it says has changed", async () => {
    expect(await make()).toBe("kept");
    expect(await make(later(HOUR_MS))).toBe("same");
    expect(await text()).toContain("How it works\n");
    await publish({ "site:home/whatItIs.statement": "You sleep in it and swim in it." }, later(HOUR_MS));
    expect(await make(later(2 * HOUR_MS))).toBe("kept");
    expect(await text()).toContain("You sleep in it and swim in it.");
    expect(await versionsOf("mane_man")).toHaveLength(2);
  });

  it("follows Settings and the areas served", async () => {
    await make();
    expect(await make(NOW, { ...COMMITTED, changeNoticeHours: 48 })).toBe("kept");
    expect(await text()).toContain("It is free until 48 hours before the visit.");
    const city = await env.DB.prepare("SELECT name FROM cities WHERE served = 1 AND active = 1 LIMIT 1").first<{
      name: string;
    }>();
    await env.DB.prepare(
      `INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('999999', 'Lake Side', ?1, 1)`,
    )
      .bind(city?.name ?? "Made up")
      .run();
    expect(await make(NOW, { ...COMMITTED, changeNoticeHours: 48 })).toBe("kept");
    expect(await text()).toContain("Lake Side");
  });

  it("stays as it last was where a price is published in it, and Growth hear which part has it, never the price", async () => {
    await make();
    const before = await text();
    await publish({ "site:home/whatItIs.statement": "Yours for Rs. 1,100." }, later(HOUR_MS));
    expect(await make(later(HOUR_MS))).toBe("refused");
    expect(await text()).toBe(before);
    expect(told.at(-1)).toContain("“What it is”");
    expect(told.at(-1)).not.toContain("1,100");
    await publish({}, later(2 * HOUR_MS));
    await make(later(2 * HOUR_MS));
    expect(told.at(-1)).toBe("settled");
  });

  it("tells Growth the part alone where the price stands after an empty line", async () => {
    await make();
    await publish({ "site:home/whatItIs.statement": "Yours to keep.\n\nRs. 1,100 a month." }, later(HOUR_MS));
    expect(await make(later(HOUR_MS))).toBe("refused");
    expect(told.at(-1)).toContain("“What it is”");
    expect(told.at(-1)).not.toContain("1,100");
  });

  it("stays as it last was where the words last published can't be read, and Growth hear", async () => {
    await make();
    const before = await text();
    await env.DB.prepare(
      "INSERT INTO site_word_publishes (id, words, lines, published_by, published_at) VALUES ('odd', '[1]', 1, 'test', ?1)",
    )
      .bind(later(HOUR_MS).toISOString())
      .run();
    expect(await make(later(HOUR_MS))).toBe("refused");
    expect(await text()).toBe(before);
    expect(told.at(-1)).toContain("Tell the developers");
  });

  it("says pincodes alone once the areas are too many, so a kind of call has room for its files", async () => {
    const city = await env.DB.prepare("SELECT name FROM cities WHERE served = 1 AND active = 1 LIMIT 1").first<{
      name: string;
    }>();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300)
       INSERT INTO serviceable_pincodes (pincode, area, city, served, neighbourhoods)
       SELECT CAST(700000 + i AS TEXT), 'Area ' || i, ?1, 1, (
         WITH RECURSIVE m(j) AS (SELECT 1 UNION ALL SELECT j + 1 FROM m WHERE j < 40)
         SELECT json_group_array('Block ' || j || ' Sector ' || i) FROM m) FROM n`,
    )
      .bind(city?.name ?? "Made up")
      .run();
    expect(await make()).toBe("kept");
    expect(await text()).toContain("700300");
    expect(await text()).not.toContain("Block 40 Sector 300");
    expect((await text()).length).toBeLessThan(TEXT_AT_MOST);
  });

  it("says it was looked at once a day, though nothing changed", async () => {
    await make();
    await make(later(2 * HOUR_MS));
    expect((await libraryItem(env.DB, "mane_man"))?.checked.at).toBe(NOW.toISOString());
    await make(later(DAY_MS));
    expect((await libraryItem(env.DB, "mane_man"))?.checked.at).toBe(later(DAY_MS).toISOString());
  });

  it("is made once by two runs at the same time", async () => {
    await Promise.all([make(), make()]);
    expect(await versionsOf("mane_man")).toHaveLength(1);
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

describe("any order of changes, stale and repeated ones among them", () => {
  it.each([1, 2, 3])(
    "leaves one version in use for each item, no words twice and no file lost: run %i",
    async (seed) => {
      const chance = seeded(seed);
      const known: { id: string; revision: string }[] = [];
      for (let step = 0; step < 45; step += 1) {
        const now = later(step * HOUR_MS);
        const who = by(chance(2) === 0 ? NEHA.actor.id : ARJUN.actor.id, now);
        const words = `Words ${String(chance(12))}.`;
        const item = known[chance(Math.max(known.length, 1))];
        const act = item === undefined ? 0 : chance(7);
        if (item === undefined || act === 0) {
          const given = { name: `Name ${String(chance(9))}`, role: LIBRARY_ROLES[chance(4)] ?? "tone", text: words };
          const done = await addLibraryItem(env.DB, { ...given, file: await fileOf(words, who) }, who);
          if (done.outcome === "done") known.push({ id: done.id, revision: await revisionOf(done.id) });
          continue;
        }
        if (act === 1 || act === 2) {
          await replaceLibraryFile(store, { ...item, text: words, file: await fileOf(words, who) }, who);
        } else if (act === 3) await useVersionAgain(env.DB, { ...item, version: 1 + chance(4), seesPrices: true }, who);
        else if (act === 4) {
          const role = LIBRARY_ROLES[chance(4)];
          await setLibraryItem(env.DB, { ...item, name: `Name ${String(chance(9))}`, role }, who);
        } else if (act === 5) await retireLibraryItem(env.DB, item, who);
        else await restoreLibraryItem(env.DB, item, who);
        // One in three goes on with what they read before, which has since changed.
        if (chance(3) > 0) item.revision = await revisionOf(item.id);
      }
      await deleteOldFiles(store, later(60 * DAY_MS));

      const wrong = await env.DB.prepare(
        `SELECT i.id FROM library_items i LEFT JOIN library_versions v ON v.item_id = i.id AND i.added_by IS NOT NULL
       GROUP BY i.id HAVING i.added_by IS NOT NULL
         AND (SUM(v.replaced_at IS NULL) <> 1 OR MAX(v.version) <> COUNT(v.id) OR MAX(CASE WHEN v.replaced_at IS NULL THEN v.version END) <> MAX(v.version))`,
      ).all();
      expect(wrong.results).toEqual([]);
      const twice = await env.DB.prepare(
        "SELECT text FROM library_versions WHERE replaced_at IS NULL GROUP BY text HAVING COUNT(*) > 1",
      ).all();
      expect(twice.results).toEqual([]);
      const held = await env.DB.prepare(
        "SELECT id FROM library_files WHERE id IN (SELECT file_id FROM library_versions) AND taken_at IS NOT NULL",
      ).all<{ id: string }>();
      const kept = (await env.LIBRARY.list()).objects.map(({ key }) => key.replace("files/", ""));
      expect(kept.sort()).toEqual(held.results.map(({ id }) => id).sort());
      const roles = await env.DB.prepare(
        `SELECT i.id FROM library_items i JOIN library_versions v ON v.item_id = i.id AND v.replaced_at IS NULL
         WHERE v.role <> i.role`,
      ).all();
      expect(roles.results).toEqual([]);
      const changes = await env.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM library_versions WHERE set_by IS NOT NULL) AS made, (SELECT COUNT(*) FROM audit_log WHERE action IN ('library.add', 'library.replace', 'library.back')) AS written",
      ).first<{ made: number; written: number }>();
      expect(changes?.made).toBe(changes?.written);
      expect(changes?.made).toBeGreaterThan(8);
    },
  );
});
