// The key of a write whose answer was lost (packages/web-kit/api.ts), kept through what is said before a key is read.

import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "../../../packages/web-kit/api.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The keys one reply goes with, pressed four times: its first answer `lost` or not, the rest not found. */
async function keysOfFour(lost: boolean): Promise<(string | null)[]> {
  const keys: (string | null)[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    if (lost && keys.length === 1) return Promise.reject(new TypeError("lost"));
    return Promise.resolve(Response.json({ error: { code: "not_found", fields: [] } }, { status: 404 }));
  });
  const client = createClient({ keyWrites: true });
  for (let press = 0; press < 4; press += 1) {
    const answer = await client.request("POST", "/api/conversations/a/replies", { json: { text: "Hello" } });
    expect(answer).toMatchObject({ ok: false, code: lost && press === 0 ? "unconfirmed" : "not_found" });
  }
  return keys;
}

it("lost, then not found again and again, a write still goes with its first key, and is said to be not found", async () => {
  const keys = await keysOfFour(true);
  expect(keys[0]).not.toBeNull();
  expect(new Set(keys).size).toBe(1);
});

it("never lost, a write not found goes with a new key each time", async () => {
  expect(new Set(await keysOfFour(false)).size).toBe(4);
});

it("said by the API itself to be unconfirmed, a write goes with its first key", async () => {
  const keys: (string | null)[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    return Promise.resolve(Response.json({ error: { code: "unconfirmed", fields: [] } }, { status: 504 }));
  });
  const client = createClient({ keyWrites: true });
  for (let press = 0; press < 3; press += 1) {
    const answer = await client.request("POST", "/api/conversations/a/replies", { json: { text: "Hello" } });
    expect(answer).toMatchObject({ ok: false, code: "unconfirmed" });
  }
  expect(keys).toHaveLength(3);
  expect(new Set(keys).size).toBe(1);
});

/** What three presses of one reply are told, and the keys they go with: a colleague signs in here after the first. */
async function afterAColleague(lost: boolean) {
  const keys: (string | null)[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    if (lost && keys.length === 1) return Promise.reject(new TypeError("lost"));
    return Promise.resolve(Response.json({ error: { code: "idempotency_key_reused", fields: [] } }, { status: 422 }));
  });
  const client = createClient({ keyWrites: true });
  const told: string[] = [];
  for (let press = 0; press < 3; press += 1) {
    const answer = await client.request("POST", "/api/conversations/a/replies", { json: { text: "Hello" } });
    told.push(answer.ok ? "done" : answer.code);
  }
  return { told, keys: new Set(keys).size };
}

it("lost, then said to be someone else's key, a write may have been done, and never goes with a new one", async () => {
  expect(await afterAColleague(true)).toEqual({ told: ["unconfirmed", "unconfirmed", "unconfirmed"], keys: 1 });
});

it("never lost, a write whose key is someone else's is told so, and goes with a new one", async () => {
  const used = "idempotency_key_reused";
  expect(await afterAColleague(false)).toEqual({ told: [used, used, used], keys: 3 });
});
