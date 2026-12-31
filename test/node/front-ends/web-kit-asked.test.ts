// What an app hears of a call as it is really sent, and of its answer before whoever asked (packages/web-kit/api.ts,
// `onAsk`): the technician app takes a refused visit off the phone by it.

import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../../../packages/web-kit/api.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a call as it goes", () => {
  it("is told once though two ask for it, and its answer heard before either has it", async () => {
    const told: string[] = [];
    const answers = [
      Response.json({ error: { code: "not_found", request_id: "t" } }, { status: 404 }),
      Response.json({ id: "v1" }),
    ];
    vi.stubGlobal("fetch", () => Promise.resolve(answers.shift()));
    const client = createClient({
      onAsk: (url) => {
        told.push(`asks ${url}`);
        return (answer) => told.push(answer.ok ? "given" : answer.code);
      },
    });
    const read = async () => {
      await client.request("GET", "/api/visits/v1");
      told.push("read");
    };
    await Promise.all([read(), read()]);
    expect(told).toEqual(["asks /api/visits/v1", "not_found", "read", "read"]);
    await read();
    expect(told.slice(4)).toEqual(["asks /api/visits/v1", "given", "read"]);
  });
});
