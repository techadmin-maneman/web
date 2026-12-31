// The key a lost write keeps (packages/web-kit/api.ts), where the same write goes out twice at once and another between
// them: whichever of the two is answered first, the lost one is sent again under its own.

import { afterEach, expect, it, vi } from "vitest";
import { createClient } from "../../../packages/web-kit/api.ts";

interface Paths {
  "/api/auth/otp": {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    post: {
      parameters: { query?: never; header?: never; path?: never; cookie?: never };
      requestBody: { content: { "application/json": { mobile: string } } };
      responses: {
        202: { headers: Record<string, unknown>; content: { "application/json": { challenge_id: string } } };
      };
    };
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { order: "before the later one is answered", first: [0, 2] },
  { order: "after the later one is answered", first: [2, 0] },
])("lost $order keeps its key, which the same one sent since does not take", async ({ first }) => {
  const keys: (string | null)[] = [];
  const ends: ((lost: boolean) => void)[] = [];
  vi.stubGlobal(
    "fetch",
    (_url: string, init: RequestInit) =>
      new Promise<Response>((give, lose) => {
        keys.push(new Headers(init.headers).get("Idempotency-Key"));
        ends.push((lost) => {
          if (lost) lose(new TypeError("lost"));
          else give(Response.json({ challenge_id: "c" }, { status: 202 }));
        });
      }),
  );
  const api = createClient<Paths, "not_found">({ keyWrites: true });
  const press = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
  const out = [press("9810000001"), press("9810000002"), press("9810000001")];
  ends[1]?.(false);
  for (const nth of first) {
    ends[nth]?.(nth === 0);
    await out[nth];
  }
  const again = press("9810000001");
  ends[3]?.(false);
  await again;
  const [lost, , later, sentAgain] = keys;
  expect([sentAgain === lost, later === lost]).toEqual([true, false]);
});

it("keeps a call's own key from another's, and another's from it, its answer heard or lost", async () => {
  const keys: (string | null)[] = [];
  let isLost = true;
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    return isLost ? Promise.reject(new TypeError("lost")) : Promise.resolve(Response.json({ challenge_id: "c" }));
  });
  const api = createClient<Paths, "not_found">({ keyWrites: true });
  const press = (headers?: Record<string, string>) =>
    api.request("POST", "/api/x", { json: { text: "a" }, ...(headers === undefined ? {} : { headers }) });
  const own = { "Idempotency-Key": "a key of its own" };
  expect(await press(own)).toMatchObject({ code: "unconfirmed" });
  await press();
  await press(own);
  isLost = false;
  await press(own);
  await press();
  await press();
  const [, lost, , , sentAgain, later] = keys;
  expect(keys.filter((key) => key === own["Idempotency-Key"])).toHaveLength(3);
  expect([lost === own["Idempotency-Key"], sentAgain === lost, later === lost]).toEqual([false, true, false]);
});

it("sends no key with a call that only looks, so one asked again after a lost answer is answered as things stand", async () => {
  const keys: (string | null)[] = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get("Idempotency-Key"));
    return Promise.reject(new TypeError("lost"));
  });
  const api = createClient<Paths, "not_found">({ keyWrites: true });
  const asks = [{ json: { confirm: false } }, { json: { text: "a" }, looks: true }] as const;
  for (const asked of asks) expect(await api.request("POST", "/api/x", asked)).toMatchObject({ code: "offline" });
  expect(await api.request("POST", "/api/x", { json: { confirm: true } })).toMatchObject({ code: "unconfirmed" });
  expect(keys).toEqual([null, null, expect.any(String)]);
});
