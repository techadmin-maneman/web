// A change of number withdrawn and put back, by which device does each (src/domain/clients/number-change.ts). Only the
// device that asked may put it back, only what it withdrew itself, and only it is left signed in once ops confirm,
// whatever order the client's devices act in. Every number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { decideNumberChange } from "../../../src/domain/clients/number-change.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { aPerson } from "../fixtures/index.ts";
import { appFor, fakeDependencies, fakeQueue, markDatabase, NOW, request, type TestDependencies } from "../helpers.ts";
import { ORIGIN } from "./client-profile-fixtures.ts";

const MINUTES = 60_000;

let deps: TestDependencies;
let ops: App;
/** How long after NOW the client's devices act. */
let after: number;

beforeEach(async () => {
  deps = fakeDependencies();
  ops = appFor("local", deps, {}, "ops");
  after = 0;
  await markDatabase();
});

const send = (app: App, method: string, path: string, options: { cookie?: string; body?: unknown } = {}) =>
  request(
    app,
    path,
    {
      method,
      headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: options.cookie ?? "" },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    },
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
  );

const codeTo = (mobile: string) => deps.sentCodes.findLast((each) => each.to === mobile)?.code ?? "";

/** One phone or browser signed in to the account. */
interface Device {
  readonly ask: () => Promise<string>;
  readonly prove: (id: string) => Promise<void>;
  /** With no change named, as a copy of the app from before it named one asks. */
  readonly withdraw: (id?: string) => Promise<number>;
  readonly undo: (id: string) => Promise<number>;
  readonly signOut: () => Promise<number>;
  readonly isSignedIn: () => Promise<boolean>;
  /** Whether the profile says this device asked for the change under way; null with none. */
  readonly askedHere: () => Promise<boolean | null>;
}

/** Client `n`, their number, the number they ask for, and a device of theirs. */
async function clientWith(n: number) {
  const id = `p${String(n)}`;
  const [old, next] = [`+9198100010${String(n).padStart(2, "0")}`, `+9198100020${String(n).padStart(2, "0")}`];
  await aPerson({ id, mobile_e164: old, name: "Rohit Malhotra", contactable: 1 });
  const device = async (): Promise<Device> => {
    const token = await openSession(env.DB, { kind: "client", subjectId: id, deviceLabel: null, now: NOW });
    const from = (method: string, path: string, body?: unknown) =>
      send(
        appFor("local", { ...deps, now: () => new Date(NOW.getTime() + after) }, {}, "client"),
        ...([method, path, { cookie: `mm_app=${token}`, ...(body === undefined ? {} : { body }) }] as const),
      );
    return {
      ask: async () => {
        const asked = await from("POST", "/api/number-change", { new_mobile: next.slice(3) });
        expect(asked.status).toBe(202);
        return (await asked.json<{ request_id: string }>()).request_id;
      },
      prove: async (change) => {
        for (const [number, mobile] of [
          ["old", old],
          ["new", next],
        ] as const)
          await from("POST", "/api/number-change/verify", { request_id: change, number, code: codeTo(mobile) });
      },
      withdraw: async (change) =>
        (await from("DELETE", `/api/number-change${change === undefined ? "" : `?request_id=${change}`}`)).status,
      undo: async (change) => (await from("POST", "/api/number-change/restore", { request_id: change })).status,
      signOut: async () => (await from("POST", "/api/auth/logout")).status,
      isSignedIn: async () => (await from("GET", "/api/me")).status === 200,
      askedHere: async () => {
        const read = await (
          await from("GET", "/api/profile")
        ).json<{ number_change: { asked_here: boolean } | null }>();
        return read.number_change === null ? null : read.number_change.asked_here;
      },
    };
  };
  return { id, device };
}

const confirm = async (change: string) =>
  (await send(ops, "POST", `/api/number-changes/${change}/decision`, { body: { decision: "confirm", reason: null } }))
    .status;

/** What the route decides one with. */
const deciding = (change: string, decision: "confirm" | "reject") => ({
  ...{ id: change, decision, staff: "ops@example.test", reason: "Not them", now: NOW, alongside: () => [] },
  audit: {
    surface: "ops" as const,
    actor: { kind: "staff" as const, id: "ops@example.test" },
    action: "number_change.decide" as const,
    requestId: null,
    subject: { kind: "number_change" as const, id: change },
  },
});

describe("a change of number, on two devices", () => {
  let client: Device;
  let oldPhone: Device;

  beforeEach(async () => {
    const { device } = await clientWith(1);
    client = await device();
    oldPhone = await device();
  });

  it("asked on one, is not put back by the other that withdrew it, so ops never leave that one signed in", async () => {
    const change = await client.ask();
    await client.prove(change);
    expect(await oldPhone.withdraw(change)).toBe(204);
    expect(await oldPhone.undo(change)).toBe(409);
    expect(await confirm(change)).toBe(404);
    expect(await client.isSignedIn()).toBe(true);
  });

  it("asked on an old phone, is not put back there once the client withdrew it on their own", async () => {
    const change = await oldPhone.ask();
    await oldPhone.prove(change);
    expect(await client.withdraw(change)).toBe(204);
    expect(await oldPhone.undo(change)).toBe(409);
    expect(await client.undo(change)).toBe(409);
    expect(await confirm(change)).toBe(404);
    expect(await client.isSignedIn()).toBe(true);
  });

  it("asked, withdrawn and put back on one, leaves that one signed in and the other out", async () => {
    const change = await client.ask();
    await client.prove(change);
    await client.withdraw(change);
    expect(await oldPhone.undo(change)).toBe(409);
    expect(await client.undo(change)).toBe(204);
    expect(await confirm(change)).toBe(200);
    expect(await client.isSignedIn()).toBe(true);
    expect(await oldPhone.isSignedIn()).toBe(false);
  });

  it("withdrawn on both at once, is put back by neither, whichever came first", async () => {
    for (const [first, second] of [
      [client, oldPhone],
      [oldPhone, client],
    ] as const) {
      const change = await client.ask();
      await client.prove(change);
      expect(await first.withdraw(change)).toBe(204);
      expect(await second.withdraw(change)).toBe(204);
      expect(await client.undo(change)).toBe(409);
      expect(await oldPhone.undo(change)).toBe(409);
    }
  });

  it("withdrawn once more by a copy of the app that names no change, is put back by neither", async () => {
    const change = await oldPhone.ask();
    await oldPhone.withdraw(change);
    expect(await client.withdraw()).toBe(204);
    expect(await oldPhone.undo(change)).toBe(409);
  });

  it.each(["confirm", "reject"] as const)("withdrawn as ops %s it, has nothing of that written", async (decision) => {
    const change = await oldPhone.ask();
    await oldPhone.prove(change);
    // Between ops' reading of it and the write.
    const meanwhile = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        expect(await client.withdraw(change)).toBe(204);
        return env.DB.batch(statements);
      },
    } as unknown as D1Database;
    const decided = await decideNumberChange(meanwhile, deciding(change, decision));
    expect(decided).toBe("not_waiting");
    expect(await env.DB.prepare("SELECT state, session_id, decided_by FROM number_change_requests").first()).toEqual({
      ...{ state: "withdrawn", session_id: null, decided_by: null },
    });
    expect(await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = 'p1'").first("mobile_e164")).toBe(
      "+919810001001",
    );
    expect(await env.DB.prepare("SELECT 1 FROM audit_log WHERE action = 'number_change.decide'").first()).toBeNull();
    expect(await client.isSignedIn()).toBe(true);
  });

  it.each(["confirm", "reject"] as const)(
    "whose client is erased as ops %s it, leaves whoever else holds the number as they were",
    async (decision) => {
      const change = await oldPhone.ask();
      await oldPhone.prove(change);
      const next = await env.DB.prepare("SELECT new_mobile_e164 FROM number_change_requests").first("new_mobile_e164");
      // A lead with that number, who would give it up to the client.
      await env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('lead', ?2, ?1, 'Dev Rao')")
        .bind(next, NOW.toISOString())
        .run();
      const meanwhile = {
        prepare: (sql: string) => env.DB.prepare(sql),
        batch: async (statements: D1PreparedStatement[]) => {
          await env.DB.prepare("DELETE FROM otp_challenges").run();
          await env.DB.prepare("DELETE FROM number_change_requests").run();
          return env.DB.batch(statements);
        },
      } as unknown as D1Database;
      expect(await decideNumberChange(meanwhile, deciding(change, decision))).toBe("not_waiting");
      expect(await env.DB.prepare("SELECT mobile_e164 FROM people WHERE id = 'lead'").first("mobile_e164")).toBe(next);
      expect(await env.DB.prepare("SELECT 1 FROM audit_log WHERE action = 'number_change.decide'").first()).toBeNull();
      expect(await env.DB.prepare("SELECT 1 FROM number_change_requests").first()).toBeNull();
    },
  );

  it("asked before the device was kept, is withdrawn for good", async () => {
    const change = await client.ask();
    await env.DB.prepare("UPDATE number_change_requests SET session_id = NULL").run();
    expect(await client.askedHere()).toBe(false);
    expect(await client.withdraw(change)).toBe(204);
    expect(await client.undo(change)).toBe(409);
  });

  it("is said to have been asked for here on the one that asked alone", async () => {
    expect(await client.askedHere()).toBeNull();
    await client.ask();
    expect(await client.askedHere()).toBe(true);
    expect(await oldPhone.askedHere()).toBe(false);
  });
});

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SEEDS = 40;
const STEPS = 24;
/** How often each is done, of the whole. */
const ACTS = [
  ...["ask", "prove", "prove", "prove", "withdraw", "withdraw", "withdraw", "undo", "undo", "undo", "undo", "undo"],
  ...["wait", "confirm", "leave"],
] as const;

describe("a change of number, on three devices in any order", () => {
  /** What became of each, over every order, so that none of them passes by never being reached. */
  const seen = { putBack: 0, refused: 0, confirmed: 0 };

  it.each(Array.from({ length: SEEDS }, (_, seed) => seed))(
    "leaves nobody but the one that asked signed in, %i",
    async (seed) => {
      const next = numbers(seed);
      const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
      const { device } = await clientWith(seed);
      const devices = [await device(), await device(), await device()];
      const did: string[] = [];
      const gone = new Set<Device>();
      let asks = 0;
      /** The latest change, as the rule has it. */
      let now: { id: string; asker: Device; state: "open" | "withdrawn"; isProven: boolean } | null = null;
      let isFinal = false;
      let [askedAt, withdrawnAt] = [0, 0];

      for (let step = 0; step < STEPS; step += 1) {
        const by = pick(devices);
        if (gone.has(by)) continue;
        const what = step === 0 ? "ask" : pick(ACTS);
        did.push(`${what} ${String(devices.indexOf(by))}`);
        const said = did.join(", ");
        if (what === "wait") after += pick([1, 4, 11]) * MINUTES;
        else if (what === "leave") {
          expect(await by.signOut(), said).toBe(204);
          gone.add(by);
        } else if (what === "ask") {
          // Three a day (rate_limited after).
          if (asks === 3) continue;
          asks += 1;
          now = { id: await by.ask(), asker: by, state: "open", isProven: false };
          [isFinal, askedAt] = [false, after];
        } else if (now === null) continue;
        else if (what === "prove") {
          await by.prove(now.id);
          if (now.state === "open" && after - askedAt < 10 * MINUTES) now.isProven = true;
        } else if (what === "withdraw") {
          expect(await by.withdraw(pick([now.id, undefined])), said).toBe(204);
          if (now.state === "open") withdrawnAt = after;
          now.state = "withdrawn";
          if (by !== now.asker) isFinal = true;
        } else if (what === "undo") {
          const isInTime = after - askedAt < 10 * MINUTES || (now.isProven && after - withdrawnAt < 10 * MINUTES);
          const mayUndo = by === now.asker && !isFinal && isInTime;
          const expected = now.state === "open" ? 404 : mayUndo ? 204 : 409;
          expect(await by.undo(now.id), said).toBe(expected);
          if (expected === 409) seen.refused += 1;
          if (expected !== 204) continue;
          now.state = "open";
          seen.putBack += 1;
        } else {
          const isWaiting = now.state === "open" && now.isProven;
          expect(await confirm(now.id), said).toBe(isWaiting ? 200 : 404);
          if (!isWaiting) continue;
          for (const each of devices) expect(await each.isSignedIn(), said).toBe(each === now.asker && !gone.has(each));
          seen.confirmed += 1;
          return;
        }
      }
      for (const each of devices) expect(await each.isSignedIn(), did.join(", ")).toBe(!gone.has(each));
    },
  );

  it("reaches each of them", () => {
    expect(seen.putBack).toBeGreaterThan(5);
    expect(seen.refused).toBeGreaterThan(5);
    expect(seen.confirmed).toBeGreaterThan(5);
  });
});
