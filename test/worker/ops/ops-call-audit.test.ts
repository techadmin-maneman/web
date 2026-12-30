// The entry each call to the ops console writes (src/http/audit.ts): whose record it opened and the path called, one
// entry for a look repeated within ten minutes, and none for the health check or a path no route answers. Every
// address and ID is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { WORDS_ROUTES } from "../../../src/policy/words-routes.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const CLIENT = "0d1e2f30-0000-4000-8000-000000000001";
const OTHER_CLIENT = "0d1e2f30-0000-4000-8000-000000000002";
const VISIT = "0a1b2c3d-0000-4000-8000-000000000001";

let clock: Date;

/** The ops console, called by this member of staff, on the test's clock. */
function opsAs(email: string): App {
  const access = { verify: () => Promise.resolve({ ok: true as const, identity: { kind: "staff" as const, email } }) };
  return appFor("local", fakeDependencies({ access, now: () => clock }), {}, "ops");
}

const minutesOn = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const post = (app: App, path: string) =>
  request(app, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ code: "WELCOME" }),
  });

interface CallRow {
  actor: string;
  subject_kind: string | null;
  subject_id: string | null;
  detail: { method: string; route: string; path: string };
}

async function calls(): Promise<CallRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT actor, subject_kind, subject_id, detail FROM audit_log WHERE action = 'ops.call' ORDER BY id",
  ).all<Omit<CallRow, "detail"> & { detail: string }>();
  return results.map((row) => ({ ...row, detail: JSON.parse(row.detail) as CallRow["detail"] }));
}

beforeEach(async () => {
  clock = NOW;
  await markDatabase();
});

describe("whose record a call opened", () => {
  it("names the client whose record was opened, and the path called", async () => {
    await request(opsAs("care@maneman.in"), `/api/clients/${CLIENT}/photos`);

    expect(await calls()).toEqual([
      {
        actor: "care@maneman.in",
        subject_kind: "person",
        subject_id: CLIENT,
        detail: { method: "GET", route: "/api/clients/:id/photos", path: `/api/clients/${CLIENT}/photos` },
      },
    ]);
  });

  it("names the visit a call acted on", async () => {
    await post(opsAs("care@maneman.in"), `/api/visits/${VISIT}/discount-code`);

    expect(await calls()).toMatchObject([{ subject_kind: "appointment", subject_id: VISIT }]);
  });

  /** Every route of one AI call: a transcript is read and judged there. */
  const OF_ONE_CALL = Object.keys(WORDS_ROUTES).filter((route) => /^\w+ \/api\/calls\/\{/.test(route));
  it("has routes of one AI call to name it for", () => {
    expect(OF_ONE_CALL).toContain("GET /api/calls/{id}");
    expect(OF_ONE_CALL).toContain("POST /api/calls/{id}/review");
  });
  it.each(OF_ONE_CALL)("names each AI call opened within ten minutes: %s", async (route) => {
    const [method = "", path = ""] = route.split(" ");
    const app = opsAs("care@maneman.in");
    for (const id of [CLIENT, VISIT]) {
      const at = path.replace(/\{\w+\}/, id);
      await (method === "GET" ? request(app, at) : post(app, at));
    }
    const named = (id: string) => ({
      ...{ subject_kind: "call", subject_id: id },
      detail: { method, path: path.replace(/\{\w+\}/, id) },
    });
    const written = (await calls()).toSorted((one, other) =>
      (one.subject_id ?? "") < (other.subject_id ?? "") ? -1 : 1,
    );
    expect(written).toMatchObject([named(VISIT), named(CLIENT)]);
  });

  it("names the client and the call of each transcript opened within ten minutes", async () => {
    const app = opsAs("care@maneman.in");
    const at = (call: string) => `/api/clients/${CLIENT}/calls/${call}/transcript`;
    for (const call of [OTHER_CLIENT, VISIT, VISIT]) await request(app, at(call));
    const written = await calls();
    expect(written.map(({ detail }) => detail.path).sort()).toEqual([at(VISIT), at(OTHER_CLIENT)].sort());
    expect(written).toMatchObject(written.map(() => ({ subject_kind: "person", subject_id: CLIENT })));
  });

  it("names no one for a call about no one's record", async () => {
    await request(opsAs("care@maneman.in"), "/api/storage");

    expect(await calls()).toEqual([
      {
        actor: "care@maneman.in",
        subject_kind: null,
        subject_id: null,
        detail: { method: "GET", route: "/api/storage", path: "/api/storage" },
      },
    ]);
  });

  // The log said a route was called, never whose record it was.
  it("keeps nothing but an ID from a path: a number typed in its place stays out of the log", async () => {
    await request(opsAs("care@maneman.in"), "/api/clients/9876543210");

    expect(await calls()).toEqual([
      {
        actor: "care@maneman.in",
        subject_kind: null,
        subject_id: null,
        detail: { method: "GET", route: "/api/clients/:id", path: "/api/clients/:id" },
      },
    ]);
  });
});

describe("what is not written", () => {
  // Most of the log was the health check and paths no route answers.
  it("writes nothing for the health check, or for a path no route answers", async () => {
    const ops = opsAs("care@maneman.in");

    expect((await request(ops, "/api/health")).status).toBe(200);
    expect((await request(ops, "/api/no-such-thing")).status).toBe(404);
    const deleted = await request(ops, "/api/storage", {
      method: "DELETE",
      headers: { Origin: "https://maneman.test" },
    });
    expect(deleted.status).toBe(404);
    expect(await calls()).toEqual([]);
  });

  it("writes one entry for a look repeated within ten minutes, and another once they have passed", async () => {
    const ops = opsAs("dispatch@maneman.in");

    await request(ops, "/api/dispatch");
    clock = minutesOn(4);
    await request(ops, "/api/dispatch");
    clock = minutesOn(9);
    await request(ops, "/api/dispatch");
    expect(await calls()).toHaveLength(1);

    clock = minutesOn(20);
    await request(ops, "/api/dispatch");
    expect(await calls()).toHaveLength(2);
  });

  it("names the client whose times are asked for, and writes one entry for each of two looked at in ten minutes", async () => {
    const asked = (client: string) => `/api/visits/availability?client=${client}&kind=service`;
    await request(opsAs("dispatch@maneman.in"), asked(CLIENT));
    await request(opsAs("dispatch@maneman.in"), asked(OTHER_CLIENT));
    await request(opsAs("dispatch@maneman.in"), asked(CLIENT));
    await request(opsAs("dispatch@maneman.in"), asked("98100"));

    expect((await calls()).map((row) => [row.subject_kind, row.subject_id, row.detail.path])).toEqual([
      ["person", CLIENT, "/api/visits/availability"],
      ["person", OTHER_CLIENT, "/api/visits/availability"],
      [null, null, "/api/visits/availability"],
    ]);
  });

  it("names the client whose messages, tasks or activity are read, and nobody where the whole list is", async () => {
    const lists = ["/api/conversations", "/api/tasks", "/api/activity"];
    for (const list of lists) {
      await request(opsAs("lead@maneman.in"), `${list}?person=${CLIENT}`);
      await request(opsAs("lead@maneman.in"), list);
    }

    expect((await calls()).map((row) => [row.subject_kind, row.subject_id, row.detail.path])).toEqual(
      lists.flatMap((list) => [
        ["person", CLIENT, list],
        [null, null, list],
      ]),
    );
  });

  it("names the client pasted into the query with a space before them", async () => {
    await request(opsAs("lead@maneman.in"), `/api/activity?person=%20${CLIENT}`);

    expect((await calls()).map((row) => row.subject_id)).toEqual([CLIENT]);
  });

  it("writes each client's record opened, each member of staff's look, and every change", async () => {
    await request(opsAs("care@maneman.in"), `/api/clients/${CLIENT}`);
    await request(opsAs("care@maneman.in"), `/api/clients/${OTHER_CLIENT}`);
    await request(opsAs("lead@maneman.in"), `/api/clients/${CLIENT}`);
    await post(opsAs("care@maneman.in"), `/api/visits/${VISIT}/discount-code`);
    await post(opsAs("care@maneman.in"), `/api/visits/${VISIT}/discount-code`);

    expect((await calls()).map((row) => [row.actor, row.detail.method, row.subject_id])).toEqual([
      ["care@maneman.in", "GET", CLIENT],
      ["care@maneman.in", "GET", OTHER_CLIENT],
      ["lead@maneman.in", "GET", CLIENT],
      ["care@maneman.in", "POST", VISIT],
      ["care@maneman.in", "POST", VISIT],
    ]);
  });
});
