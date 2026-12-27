// The rows of test calls, and the callers that come ready (migrations/0336_call_tries.sql).

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callerRefusal, type Caller } from "../../../src/policy/kept-callers.ts";
import { NOW } from "../basics.ts";

describe("the callers that come ready", () => {
  const ready = async () =>
    (
      await env.DB.prepare("SELECT kind_id, name, part, goes_well FROM call_callers ORDER BY kept_at, id").all<
        Caller & { readonly kind_id: string }
      >()
    ).results;

  it("are four for each of the five kinds, in the order they were written", async () => {
    const byKind = Map.groupBy(await ready(), ({ kind_id }) => kind_id);
    const { results: kinds } = await env.DB.prepare("SELECT id FROM call_kinds").all<{ id: string }>();
    expect(kinds).toHaveLength(5);
    expect(kinds.map(({ id }) => byKind.get(id)?.length)).toEqual([4, 4, 4, 4, 4]);
    expect(byKind.get("demo_booking")?.map(({ name }) => name)).toEqual([
      ...["Asks the price twice", "Busy, call later", "Has to ask at home", "Speaks only Hindi"],
    ]);
  });

  it("have a part of three lines, and are held to what one kept from a call is", async () => {
    for (const caller of await ready()) {
      expect(caller.part.split("\n")).toHaveLength(3);
      expect(callerRefusal(caller, { name: "", places: [] }), caller.name).toBeNull();
    }
  });
});

describe("a try's row", () => {
  const add = (state: string, more: Readonly<Record<string, unknown>> = {}) => {
    const row = {
      ...{ id: crypto.randomUUID(), kind_id: "demo_booking", caller_id: "demo_booking_1", staff: "neha@example.com" },
      ...{
        language: "hi",
        shape: "{}",
        said: "s",
        sent_hash: "h",
        provider: "sparrow",
        state,
        placed_at: NOW.toISOString(),
      },
      ...more,
    };
    const names = Object.keys(row);
    return env.DB.prepare(`INSERT INTO call_tries (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`)
      .bind(...Object.values(row))
      .run();
  };
  const ended_at = NOW.toISOString();

  it("is open or ended, as its state says", async () => {
    await add("placing");
    await add("calling", { provider_call_id: "c1" });
    await add("nobody", { ended_at });
    await add("scored", { ended_at, score: 0, scored: "{}" });
    await expect(add("calling", { provider_call_id: "c2", ended_at })).rejects.toThrow("CHECK");
    await expect(add("nobody")).rejects.toThrow("CHECK");
    await expect(add("over", { ended_at })).rejects.toThrow("CHECK");
  });

  it("has a score where it was scored, and nowhere else", async () => {
    await expect(add("scored", { ended_at })).rejects.toThrow("CHECK");
    await expect(add("not_scored", { ended_at, score: 40, scored: "{}" })).rejects.toThrow("CHECK");
  });

  it("is one call's alone", async () => {
    await add("calling", { provider_call_id: "c1" });
    await expect(add("calling", { provider_call_id: "c1" })).rejects.toThrow("UNIQUE");
  });
});
