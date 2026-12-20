// The patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): recorded and changed on
// their page in the console, and Growth's call two weeks before it ends, on the Tasks board. NOW is Monday 21 September
// 2026, noon in India. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { endsMonth, PATCH_RULE } from "../../../src/policy/current-patch.ts";
import { patchSeenStatements, setCurrentPatch } from "../../../src/domain/clients/current-patch.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { anAddress, aPerson, aVisit } from "../fixtures/index.ts";

const ops = () => appFor("local", fakeDependencies(), {}, "ops");
const send = (path: string, body?: object) =>
  request(ops(), path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

let client: string;
const FRENCH_LACE = { kind: "french_lace", fitted_month: "2026-04", ends_month: "2026-10", calls_stopped: false };
const record = (changes: object = {}) => send(`/api/clients/${client}/current-patch`, { ...FRENCH_LACE, ...changes });
const onPage = async () =>
  (await (await send(`/api/clients/${client}`)).json<{ current_patch: unknown }>()).current_patch;

/** How many months each type is worn until ops set others. */
const WORN = { mono: 8, french_lace: 6, silk: 6, skin: 4, other: 6 };

interface Task {
  readonly id: string;
  readonly facts: object;
  readonly since: string;
}
const calls = async (): Promise<Task[]> => {
  const board = await (await send("/api/tasks")).json<{ groups: { group: string; tasks: Task[] }[] }>();
  return board.groups.find(({ group }) => group === "patch_ending")?.tasks ?? [];
};
const rows = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  client = crypto.randomUUID();
  await aPerson({ id: client });
  await anAddress(client);
});

describe("the patch a client wears", () => {
  it("is none recorded at first, then as Care record it, with the day they call", async () => {
    expect(await onPage()).toEqual({
      patch: null,
      calls_stopped: false,
      no_contact: false,
      call_on: null,
      months_worn: WORN,
    });
    const saved = await record({ ends_month: "2027-03", fitted_month: "2026-09" });
    expect(saved.status).toBe(200);
    const now = {
      patch: { kind: "french_lace", fitted_month: "2026-09", ends_month: "2027-03" },
      ...{ calls_stopped: false, no_contact: false },
      call_on: "2027-02-15",
      months_worn: WORN,
    };
    expect(await saved.json()).toEqual(now);
    expect(await onPage()).toEqual(now);
  });

  it("keeps each one recorded, the last standing, and audits only that it was recorded", async () => {
    await record();
    await record({ kind: "silk", ends_month: "2027-01" });
    expect(await rows("SELECT kind, replaced_at IS NULL AS stands FROM current_patches ORDER BY rowid")).toEqual([
      { kind: "french_lace", stands: 0 },
      { kind: "silk", stands: 1 },
    ]);
    const entries = await rows<{ detail: string }>(
      "SELECT detail FROM audit_log WHERE action = 'client.current_patch'",
    );
    // The log outlives an erasure, so it holds nothing of what they wear, nor of whether they may be called.
    const kept = await rows<{ id: string }>("SELECT id FROM current_patches ORDER BY rowid");
    expect(entries.map(({ detail }) => JSON.parse(detail) as unknown)).toEqual(kept.map(({ id }) => ({ patch: id })));
  });

  it("is called about by its own months where it is like none of our range", async () => {
    const ends = endsMonth("other", "2026-09", PATCH_RULE);
    expect(ends).toBe("2027-03");
    expect((await record({ kind: "other", fitted_month: "2026-09", ends_month: ends })).status).toBe(200);
    expect(await onPage()).toMatchObject({
      patch: { kind: "other", fitted_month: "2026-09", ends_month: "2027-03" },
      call_on: "2027-02-15",
    });
  });

  it("refuses months with no patch, an end before its fit, and a month that is none", async () => {
    for (const [wrong, box] of [
      [{ kind: "none" }, "kind"],
      [{ ends_month: "2026-03" }, "ends_month"],
      [{ fitted_month: "2026-13", ends_month: null }, "fitted_month"],
      [{ kind: "lace" }, "kind"],
    ] as const) {
      const answer = await record(wrong);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: [box] } });
    }
    expect(await rows("SELECT id FROM current_patches")).toEqual([]);
  });

  it("is asked of nobody we have fitted, who wears ours, and still of one whose own patch we serviced", async () => {
    await aVisit({ id: "serviced", person_id: client, type: "service", tier: "own_patch", status: "completed" });
    expect((await record()).status).toBe(200);
    await aVisit({ id: "fitted", person_id: client, type: "first_fit", status: "completed" });
    expect(await onPage()).toBeNull();
    expect((await record()).status).toBe(404);
    expect(await calls()).toEqual([]);
  });

  it("is recorded by a technician with its end worked out, and changes nothing Care set of the same patch", async () => {
    await aVisit({ id: "consulted", person_id: client, type: "consultation", status: "completed" });
    const seen = async (kind: "silk" | "skin", fittedMonth: string | null) =>
      env.DB.batch([
        env.DB.prepare("SELECT 1"),
        ...(await patchSeenStatements(env.DB, {
          ...{ personId: client, appointmentId: "consulted", kind, fittedMonth, worn: WORN, now: NOW },
          firstSentAt: null,
        })),
      ]);
    await seen("silk", "2026-06");
    expect(await onPage()).toMatchObject({ patch: { kind: "silk", ends_month: "2026-12" } });
    await record({ kind: "silk", fitted_month: "2026-06", ends_month: "2027-02", calls_stopped: true });
    await seen("silk", "2026-06");
    expect(await onPage()).toMatchObject({ patch: { ends_month: "2027-02" } });
    // Another patch, and still not to be called about.
    await seen("skin", null);
    expect(await onPage()).toEqual({
      ...{ patch: { kind: "skin", fitted_month: null, ends_month: null }, calls_stopped: true, call_on: null },
      ...{ no_contact: false, months_worn: WORN },
    });
    // A phone that closes a visit late, of someone we have fitted meanwhile, records nothing.
    await aVisit({ id: "fitted", person_id: client, type: "first_fit", status: "completed" });
    await seen("silk", "2026-07");
    expect(await rows("SELECT kind FROM current_patches WHERE replaced_at IS NULL")).toEqual([{ kind: "skin" }]);
  });
});

describe("the call before it ends", () => {
  it("waits from two weeks before the month it ends, and not a day sooner", async () => {
    await record({ ends_month: "2026-11" });
    expect(await calls()).toEqual([]);
    // Recorded on 1 August, so it waits from the day the call was due.
    await record({ ends_month: "2026-10" });
    await env.DB.prepare("UPDATE current_patches SET recorded_at = '2026-08-01T06:30:00.000Z'").run();
    expect(await calls()).toEqual([
      expect.objectContaining({
        facts: { group: "patch_ending", kind: "french_lace", ends_month: "2026-10" },
        // With their number, to call.
        person: {
          id: client,
          name: expect.any(String) as string,
          mobile: expect.stringMatching(/^\+91\d{10}$/) as string,
        },
        since: "2026-09-16T18:30:00.000Z",
      }),
    ]);
  });

  it("comes the days before that ops set, and is said so on their page", async () => {
    const rule = JSON.stringify({ ...WORN, call_days: 60 });
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('patch_wear', ?1, 'ops', '2026-08-01T00:00:00.000Z')",
    )
      .bind(rule)
      .run();
    await record({ ends_month: "2026-11" });
    await env.DB.prepare("UPDATE current_patches SET recorded_at = '2026-08-01T06:30:00.000Z'").run();
    expect(await calls()).toEqual([expect.objectContaining({ since: "2026-09-01T18:30:00.000Z" })]);
    expect(await onPage()).toMatchObject({ call_on: "2026-09-02" });
  });

  it("waits from when it was recorded, where that is later, as their page says", async () => {
    await record();
    expect((await calls())[0]?.since).toBe(NOW.toISOString());
    // Not 17 September, days gone, for a call that came up today.
    expect(await onPage()).toMatchObject({ call_on: "2026-09-21" });
  });

  it("is closed with what came of it, and comes again for another patch alone", async () => {
    await record();
    const [call] = await calls();
    const closed = await send(`/api/tasks/patch_ending/${call?.id ?? ""}/close`, { reason: "Wants to think it over" });
    expect(closed.status).toBe(204);
    expect(await calls()).toEqual([]);
    // Saved again as it was, it is the same patch.
    await record();
    expect(await calls()).toEqual([]);
    await record({ kind: "skin", fitted_month: "2026-06" });
    expect(await calls()).toHaveLength(1);
  });

  it("goes as another patch is recorded that ends later, nobody having called", async () => {
    await record();
    expect(await calls()).toHaveLength(1);
    await record({ kind: "mono", ends_month: "2027-08" });
    expect(await calls()).toEqual([]);
  });

  it("is never about an erased person, whatever reached their record since", async () => {
    await record();
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), client).run();
    expect(await calls()).toEqual([]);
  });

  // The close was on its way as they were erased, and wrote what they wear on a record just emptied.
  it("is not recorded of an erased person, by Care or a technician's close", async () => {
    await aVisit({ id: "consulted", person_id: client, type: "consultation", status: "completed" });
    const worn = { kind: "skin", fittedMonth: "2026-08", worn: WORN, now: NOW } as const;
    const closing = await patchSeenStatements(env.DB, {
      ...{ personId: client, appointmentId: "consulted", ...worn, firstSentAt: null },
    });
    expect(closing).not.toEqual([]);
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), client).run();
    await env.DB.batch(closing);
    const patch = { kind: "skin", fitted_month: "2026-08", ends_month: null } as const;
    const audit = { surface: "ops", actor: { kind: "service", id: "ci.access" }, requestId: "req-1" } as const;
    await setCurrentPatch(env.DB, { personId: client, patch, callsStopped: false, audit, now: NOW });
    expect(await rows("SELECT id FROM current_patches")).toEqual([]);
  });

  it("stops where they asked not to be called, for every patch after, until Care say otherwise", async () => {
    await record({ calls_stopped: true });
    expect(await calls()).toEqual([]);
    await record({ kind: "skin", calls_stopped: true });
    expect(await calls()).toEqual([]);
    await record({ kind: "skin", calls_stopped: false });
    expect(await calls()).toHaveLength(1);
  });

  it("leaves nothing of them once erased, the words a call was closed with included", async () => {
    await record();
    const [call] = await calls();
    await send(`/api/tasks/patch_ending/${call?.id ?? ""}/close`, { reason: "Moving to Pune" });
    await record({ kind: "skin" });
    expect((await send(`/api/clients/${client}/erasure`, {})).status).toBe(200);
    expect(await rows("SELECT id FROM current_patches")).toEqual([]);
    expect(await rows("SELECT reason FROM task_closures")).toEqual([{ reason: null }]);
  });
});
