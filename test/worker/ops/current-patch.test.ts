// The patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md): recorded and changed on
// their page in the console, and Growth's call two weeks before it ends, on the Tasks board. NOW is Monday 21 September
// 2026, noon in India. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { endsMonth, PATCH_RULE } from "../../../src/policy/current-patch.ts";
import {
  bookedPatchStatements,
  patchSeenStatements,
  setCurrentPatch,
} from "../../../src/domain/clients/current-patch.ts";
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
const FRENCH_LACE = {
  ...{ brand: "Norvane", kind: "french_lace", fitted_month: "2026-04", last_service_date: null },
  calls_stopped: false,
};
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
      ...{ last_service_on: null, service_days: 30, next_service_on: null, welcome: "no_consent" },
    });
    const saved = await record({ fitted_month: "2026-09", last_service_date: "2026-09-05" });
    expect(saved.status).toBe(200);
    const now = {
      patch: {
        ...{ brand: "Norvane", kind: "french_lace", fitted_month: "2026-09", ends_month: "2027-03" },
        last_service_date: "2026-09-05",
      },
      ...{ calls_stopped: false, no_contact: false },
      call_on: "2027-02-15",
      months_worn: WORN,
      ...{ last_service_on: "2026-09-05", service_days: 30, next_service_on: "2026-10-05", welcome: null },
    };
    expect(await saved.json()).toEqual(now);
    expect(await onPage()).toEqual(now);
  });

  it("keeps each one recorded, the last standing, and audits only that it was recorded", async () => {
    await record();
    await record({ kind: "silk" });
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
    expect((await record({ kind: "other", fitted_month: "2026-09" })).status).toBe(200);
    expect(await onPage()).toMatchObject({
      patch: { kind: "other", fitted_month: "2026-09", ends_month: "2027-03" },
      call_on: "2027-02-15",
    });
  });

  it("keeps its row as a brand or a last service is put right, and who first recorded it", async () => {
    await record({ brand: null });
    await record({ brand: "Marrowby Hair", last_service_date: "2026-09-01" });
    expect(
      await rows(
        "SELECT brand, last_service_date, recorded_from, recorded_by IS NOT NULL AS named FROM current_patches",
      ),
    ).toEqual([{ brand: "Marrowby Hair", last_service_date: "2026-09-01", recorded_from: "console", named: 1 }]);
  });

  it("refuses details with no patch, a service still to come, and a month that is none", async () => {
    for (const [wrong, box] of [
      [{ kind: "none" }, "kind"],
      [{ kind: "none", fitted_month: null }, "kind"],
      [{ last_service_date: "2026-09-22" }, "last_service_date"],
      [{ fitted_month: "2026-13" }, "fitted_month"],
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
    // Our own service of it is its last, once later than the one elsewhere.
    expect((await record({ last_service_date: "2026-01-02" })).status).toBe(200);
    expect(await onPage()).toMatchObject({ last_service_on: "2026-09-22" });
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
          ...{ personId: client, appointmentId: "consulted", from: "demo", worn: WORN, now: NOW },
          ...{ patch: { kind, fitted_month: fittedMonth }, firstSentAt: null },
        })),
      ]);
    await seen("silk", "2026-06");
    expect(await onPage()).toMatchObject({ patch: { kind: "silk", ends_month: "2026-12" } });
    await record({ kind: "silk", fitted_month: "2026-06", last_service_date: "2026-09-01", calls_stopped: true });
    // An end Care typed before ends were worked out.
    await env.DB.prepare("UPDATE current_patches SET ends_month = '2027-02' WHERE replaced_at IS NULL").run();
    await seen("silk", "2026-06");
    expect(await onPage()).toMatchObject({ patch: { brand: "Norvane", ends_month: "2027-02" } });
    // Another patch, its brand not yet asked, last serviced when the one before was, and still not to be called about.
    await seen("skin", null);
    expect(await onPage()).toEqual({
      patch: { brand: null, kind: "skin", fitted_month: null, ends_month: null, last_service_date: "2026-09-01" },
      ...{ calls_stopped: true, call_on: null, no_contact: false, months_worn: WORN },
      ...{ last_service_on: "2026-09-01", service_days: 30, next_service_on: "2026-10-01", welcome: null },
    });
    // A phone that closes a visit late, of someone we have fitted meanwhile, records nothing.
    await aVisit({ id: "fitted", person_id: client, type: "first_fit", status: "completed" });
    await seen("silk", "2026-07");
    expect(await rows("SELECT kind FROM current_patches WHERE replaced_at IS NULL")).toEqual([{ kind: "skin" }]);
  });
});

describe("every hair patch they have worn", () => {
  const worn = async () => (await send(`/api/clients/${client}/pieces`)).json<{ theirs: object[] }>();
  const ours = async () =>
    (await (await send(`/api/clients/${client}`)).json<{ our_patch: object | null }>()).our_patch;
  const lace = { brand: "Norvane", kind: "french_lace", fitted_month: "2026-04", ends_month: "2026-10" };

  it("lists each of theirs, newest first, one put right once, and none where they wear none", async () => {
    await record({ kind: "not_known", brand: null, fitted_month: null });
    await record();
    expect((await worn()).theirs).toEqual([expect.objectContaining({ ...lace, came_off: null })]);
    await record({ kind: "skin", brand: null, fitted_month: "2026-08" });
    expect((await worn()).theirs).toEqual([
      expect.objectContaining({ kind: "skin", brand: null, came_off: null }),
      expect.objectContaining({ ...lace, came_off: "2026-08" }),
    ]);
    await record({ kind: "none", brand: null, fitted_month: null });
    expect((await worn()).theirs).toEqual([]);
  });

  it("ends theirs on the day of our first fit, and reads ours from its piece and the visits since", async () => {
    await record();
    const done = { person_id: client, status: "completed" };
    // A service of theirs is none of ours, whose first is still to come once it is fitted.
    const theirs = { ...done, id: "theirs", type: "service", tier: "own_patch" } as const;
    await aVisit({ ...theirs, window_start: "2026-07-20T06:30:00.000Z" });
    expect(await ours()).toBeNull();
    await aVisit({ ...done, id: "fitted", type: "first_fit", window_start: "2026-08-10T06:30:00.000Z" });
    const unrecorded = { base: null, fitted_on: null, due_on: null };
    expect(await ours()).toEqual({ ...unrecorded, last_service_on: null, next_service_on: "2026-09-09" });
    await env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, base, fitted_at, replacement_due_at, synced_at)
       VALUES ('p1', 'p1', ?1, 'MM-ESS-0001-A', 'Mane Man Essential', '2026-08-10', '2027-04-10', '2026-08-10')`,
    )
      .bind(client)
      .run();
    await aVisit({ ...done, id: "serviced", type: "service", window_start: "2026-09-12T06:30:00.000Z" });
    expect(await ours()).toEqual({
      ...{ base: "Mane Man Essential", fitted_on: "2026-08-10", due_on: "2027-04-10" },
      ...{ last_service_on: "2026-09-12", next_service_on: "2026-10-12" },
    });
    expect((await worn()).theirs).toEqual([expect.objectContaining({ ...lace, came_off: "2026-08-10" })]);
  });
});

describe("booking a service of their own", () => {
  const marked = () =>
    rows(`SELECT kind, brand, recorded_from, calls_stopped_at IS NOT NULL AS stopped FROM current_patches
      WHERE replaced_at IS NULL`);
  const book = (visitId: string) =>
    env.DB.batch(bookedPatchStatements(env.DB, { personId: client, visitId, at: NOW.toISOString() }));

  it("marks one said to wear none, their ask not to be called kept, and nobody whose booking never was", async () => {
    await record({ kind: "none", brand: null, fitted_month: null, calls_stopped: true });
    const none = { kind: "none", brand: null, recorded_from: "console", stopped: 1 };
    await book("never-written");
    expect(await marked()).toEqual([none]);
    await aVisit({ id: "booked", person_id: client, type: "service", tier: "own_patch", status: "scheduled" });
    await book("booked");
    expect(await marked()).toEqual([{ ...none, kind: "not_known", recorded_from: "booking" }]);
  });

  it("leaves what is on record as it was said", async () => {
    await record();
    await aVisit({ id: "booked", person_id: client, type: "service", tier: "own_patch", status: "scheduled" });
    await book("booked");
    expect(await marked()).toEqual([{ kind: "french_lace", brand: "Norvane", recorded_from: "console", stopped: 0 }]);
  });
});

describe("the call before it ends", () => {
  it("waits from two weeks before the month it ends, and not a day sooner", async () => {
    await record({ fitted_month: "2026-05" });
    expect(await calls()).toEqual([]);
    // Recorded on 1 August, so it waits from the day the call was due.
    await record();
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
    await record({ fitted_month: "2026-05" });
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
    await record({ kind: "mono" });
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
    const patch = { kind: "skin", fitted_month: "2026-08" } as const;
    const closing = await patchSeenStatements(env.DB, {
      ...{ personId: client, appointmentId: "consulted", from: "demo", patch, worn: WORN, now: NOW, firstSentAt: null },
    });
    expect(closing).not.toEqual([]);
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), client).run();
    await env.DB.batch(closing);
    const audit = { surface: "ops", actor: { kind: "service", id: "ci.access" }, requestId: "req-1" } as const;
    await setCurrentPatch(env.DB, { personId: client, patch, worn: WORN, callsStopped: false, audit, now: NOW });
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
