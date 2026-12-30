// The front ends' one way to mm-api (packages/web-kit/api.ts): each call is
// typed from the OpenAPI document of its surface, its path, query and body
// included, and every answer is read the same way -- what a success carries,
// what a refusal says, what counts as no connection, and the one place a
// session that has ended is heard.

import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  createClient,
  type Answer,
  type CallOptions,
  type OperationAt,
  type PathOf,
  type Success,
} from "../../../packages/web-kit/api.ts";
import { puttingBack } from "../../../packages/web-kit/putting-back.ts";

/** A surface's document, as openapi-typescript writes it, cut to what the tests call. */
interface Paths {
  "/api/visits/{id}": {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    get: {
      parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
      requestBody?: never;
      responses: { 200: { headers: Record<string, unknown>; content: { "application/json": { id: string } } } };
    };
  };
  "/api/availability": {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    get: {
      parameters: {
        query: { type: string; moving?: string; pincode?: string[] };
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody?: never;
      responses: { 200: { headers: Record<string, unknown>; content: { "application/json": { days: string[] } } } };
    };
  };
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
  "/api/auth/logout": {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    post: {
      parameters: { query?: never; header?: never; path?: never; cookie?: never };
      requestBody?: never;
      responses: { 204: { headers: Record<string, unknown>; content?: never } };
    };
  };
}

type Code = "not_found" | "invalid_request" | "unauthorized" | "superseded";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Sent {
  readonly url: string;
  readonly init: RequestInit;
}

/** Answers every call with `response`, and keeps what was sent. */
function answering(response: () => Response): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Promise.resolve(response());
  });
  return sent;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const refusal = (status: number, code: string, fields?: string[]) =>
  json(status, { error: { code, request_id: "t", ...(fields === undefined ? {} : { fields }) } });

describe("a call", () => {
  it("fills in its path, and asks with the session’s cookie", async () => {
    const sent = answering(() => json(200, { id: "a/b" }));
    const answer = await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a/b" } });
    expect(sent[0]?.url).toBe("/api/visits/a%2Fb");
    expect(sent[0]?.init).toMatchObject({ method: "GET", credentials: "same-origin" });
    expect(answer).toEqual({ ok: true, status: 200, body: { id: "a/b" }, cached: false });
  });

  it("puts what it is given into the query, and leaves out what it is not", async () => {
    const sent = answering(() => json(200, { days: [] }));
    await createClient<Paths, Code>().get("/api/availability", { query: { type: "service" } });
    expect(sent[0]?.url).toBe("/api/availability?type=service");
  });

  // A list went as one value, "a,b", which a route reading the name once for each value refused or read as one.
  it("names a list in the query once for each of its values", async () => {
    const sent = answering(() => json(200, { days: [] }));
    await createClient<Paths, Code>().get("/api/availability", {
      query: { type: "service", pincode: ["110001", "110002"] },
    });
    expect(sent[0]?.url).toBe("/api/availability?type=service&pincode=110001&pincode=110002");
  });

  it("sends its body as JSON", async () => {
    const sent = answering(() => json(202, { challenge_id: "c" }));
    const answer = await createClient<Paths, Code>().post("/api/auth/otp", { body: { mobile: "9810000001" } });
    expect(sent[0]?.init).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile: "9810000001" }),
    });
    expect(answer).toMatchObject({ ok: true, status: 202, body: { challenge_id: "c" } });
  });

  it("names the page’s build, as its index.html does, so the API’s logs can tell an old one", async () => {
    const sent = answering(() => json(200, { id: "a" }));
    vi.stubGlobal("document", { querySelector: () => ({ content: "7a782035b563" }) });
    await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(new Headers(sent[0]?.init.headers).get("X-Client-Version")).toBe("7a782035b563");
  });

  it("answers null for a success with nothing in it", async () => {
    answering(() => new Response(null, { status: 204 }));
    expect(await createClient<Paths, Code>().post("/api/auth/logout")).toMatchObject({ ok: true, body: null });
  });

  it("says when the answer came from the service worker’s copy", async () => {
    answering(() => json(200, { id: "a" }, { "Mm-Served-From": "cache" }));
    const answer = await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toMatchObject({ ok: true, cached: true });
  });

  // The console's photographs: a file, not JSON, refused and lapsed like any other call.
  it("answers a file as it came, when asked for one", async () => {
    answering(() => new Response(new Blob(["jpeg"], { type: "image/jpeg" }), { status: 200 }));
    const answer = await createClient<Paths, Code>().request<Blob>("GET", "/api/photo", { file: true });
    if (!answer.ok) throw new Error("refused");
    expect(answer.body.type).toBe("image/jpeg");
    expect(await answer.body.text()).toBe("jpeg");
  });

  it("reads a refused file’s code as any other refusal’s", async () => {
    answering(() => refusal(404, "not_found"));
    const answer = await createClient<Paths, Code>().request<Blob>("GET", "/api/photo", { file: true });
    expect(answer).toMatchObject({ ok: false, status: 404, code: "not_found" });
  });
});

describe("a refusal", () => {
  it("carries the API’s code and the fields it refused", async () => {
    answering(() => refusal(400, "invalid_request", ["mobile"]));
    const answer = await createClient<Paths, Code>().post("/api/auth/otp", { body: { mobile: "1" } });
    expect(answer).toEqual({
      ok: false,
      status: 400,
      code: "invalid_request",
      fields: ["mobile"],
      moved: null,
      requestId: "t",
    });
  });

  // The screen shows it, so whoever is told "it failed" can find the call in the logs.
  it("carries the API’s ID for the call, from the refusal or else from its header", async () => {
    answering(() => refusal(500, "internal_error"));
    expect(await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } })).toMatchObject({
      requestId: "t",
    });

    answering(() => new Response("", { status: 502, headers: { "X-Request-Id": "from-the-header" } }));
    expect(await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } })).toMatchObject({
      requestId: "from-the-header",
    });

    answering(() => new Response("", { status: 502 }));
    expect(await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } })).toMatchObject({
      requestId: null,
    });
  });

  // Open point 92: a technician's write for a job ops gave to someone else names them, by first name, and when.
  it("carries whom a superseded job went to, and when", async () => {
    const moved = { technician: "Sameer", at: "2027-01-14T05:10:00.000Z" };
    answering(() => json(409, { error: { code: "superseded", request_id: "t", fields: ["technician"], moved } }));
    const answer = await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toEqual({
      ok: false,
      status: 409,
      code: "superseded",
      fields: ["technician"],
      moved,
      requestId: "t",
    });
  });

  it("is `unknown` when the API gave no code, unless the app says what such a status means", async () => {
    answering(() => new Response("", { status: 409 }));
    const plain = await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(plain).toMatchObject({ ok: false, status: 409, code: "unknown" });
    const told = createClient<Paths, Code>({ missingCode: (status) => (status === 409 ? "superseded" : "unknown") });
    expect(await told.get("/api/visits/{id}", { path: { id: "a" } })).toMatchObject({ code: "superseded" });
  });
});

describe("a keyed write", () => {
  const keyOf = (sent: Sent | undefined) => new Headers(sent?.init.headers).get("Idempotency-Key");

  it("goes with a new key each time it is answered, and with the same one again when its answer never came", async () => {
    const answers = [
      () => Promise.reject(new TypeError("lost")),
      () => Promise.resolve(json(202, { challenge_id: "c" })),
    ];
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return (answers.shift() ?? (() => Promise.resolve(json(202, { challenge_id: "c" }))))();
    });
    const api = createClient<Paths, Code>({ keyWrites: true });
    const lost = await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    expect(lost).toMatchObject({ ok: false, code: "unconfirmed" });
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    expect(keyOf(sent[0])).not.toBeNull();
    expect(keyOf(sent[1])).toBe(keyOf(sent[0]));
    expect(keyOf(sent[2])).not.toBe(keyOf(sent[0]));
  });

  const page = (status: number) =>
    new Response("<p>Sign in</p>", { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
  const none = (): Response | null => null;
  const cutOff = () => new Response('{"challenge', { status: 202, headers: { "Content-Type": "application/json" } });
  /** Each answer: what a write says for it, pressed first and after one that was lost, and whether its key is kept. */
  const ANSWERS: readonly (readonly [string, () => Response | null, [string, boolean], [string, boolean]])[] = [
    ["none at all", none, ["unconfirmed", true], ["unconfirmed", true]],
    ["one of the API's cut off", cutOff, ["unconfirmed", true], ["unconfirmed", true]],
    ["a Wi-Fi's own page", () => page(200), ["offline", true], ["unconfirmed", true]],
    ["Access's sign-in", accessRedirect, ["offline", true], ["unconfirmed", true]],
    ["an edge's failure", () => page(502), ["unconfirmed", true], ["unconfirmed", true]],
    ["an edge's refusal", () => page(403), ["unknown", false], ["unconfirmed", true]],
    [
      "the first still running",
      () => refusal(409, "idempotency_in_progress"),
      ["unconfirmed", true],
      ["unconfirmed", true],
    ],
    ["not allowed", () => refusal(403, "not_permitted"), ["not_permitted", false], ["unconfirmed", true]],
    ["the API's failure", () => refusal(500, "internal_error"), ["internal_error", false], ["unconfirmed", true]],
    ["a refusal", () => refusal(400, "invalid_request"), ["invalid_request", false], ["invalid_request", false]],
    ["done", () => json(202, { challenge_id: "c" }), ["done", false], ["done", false]],
  ];

  it.each(
    ANSWERS.flatMap(([what, answer, first, afterLost]) => [
      { what, answer, when: "pressed first", before: [], says: first[0], isKept: first[1] },
      { what, answer, when: "after a lost one", before: [none], says: afterLost[0], isKept: afterLost[1] },
      { what, answer, when: "after a Wi-Fi's page", before: [() => page(200)], says: first[0], isKept: first[1] },
    ]),
  )("answered with $what, $when, says $says", async ({ answer, before, says, isKept }) => {
    const answers: (() => Response | null)[] = [...before, answer];
    const keys: (string | null)[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      keys.push(keyOf({ url, init }));
      const reply = (answers.shift() ?? (() => json(202, { challenge_id: "c" })))();
      return reply === null ? Promise.reject(new TypeError("lost")) : Promise.resolve(reply);
    });
    const api = createClient<Paths, Code>({ keyWrites: true, onAccessLapsed: () => undefined });
    const press = () => api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    while (answers.length > 1) await press();
    const answered = await press();
    expect(answered.ok ? "done" : answered.code).toBe(says);
    await press();
    const [last, next] = keys.slice(-2);
    expect(last).toBe(keys[0]);
    expect(next === last).toBe(isKept);
  });

  it("whose answer never came goes as a new one once let go, by its own address or one it is under, and no other", async () => {
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return Promise.reject(new TypeError("lost"));
    });
    const api = createClient<Paths, Code>({ keyWrites: true });
    const press = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
    await press("9810000001");
    for (const [url, isNew] of [
      ["/api/auth/ot", false],
      ["/api/auth/otp", true],
      ["/api/auth", true],
    ] as const) {
      const before = keyOf(sent.at(-1));
      api.letGo(url);
      await press("9810000001");
      expect(keyOf(sent.at(-1)) !== before, url).toBe(isNew);
    }
  });

  it("goes as a new one from what puts a value back, and from nothing else while that is on its way or after", async () => {
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return Promise.reject(new TypeError("lost"));
    });
    const back = puttingBack();
    const api = createClient<Paths, Code>({ keyWrites: true, turns: back });
    const known = new Set<string | null>();
    const isNew = async (mobile = "9810000001") => {
      await api.post("/api/auth/otp", { body: { mobile } });
      const before = known.size;
      return known.add(keyOf(sent.at(-1))).size > before;
    };
    await isNew();
    await isNew("9810000002");
    let end: (() => void) | null = null;
    const undo = back.anew(async () => {
      const first = await isNew();
      await new Promise<void>((resolve) => {
        end = resolve;
      });
      return first;
    });
    // Its write has had its answer lost, and it is still out.
    const letGo = await vi.waitFor(() => end ?? Promise.reject(new Error("not sent yet")));
    // Free visits given again after a lost answer, say, while an Undo is out: given once.
    expect([await isNew("9810000002"), sent.length]).toEqual([false, 4]);
    letGo();
    // Its own lost key is not kept: a later save of the same value would be answered from it, with nothing written.
    expect([await undo, await isNew(), await isNew(), sent.length]).toEqual([true, true, false, 6]);
  });

  it("waits for one that puts a value back, but for a call sent ahead, as an SOS is", async () => {
    const sent: string[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      sent.push(typeof init.body === "string" ? init.body : "");
      return sent.length === 1 ? new Promise(() => undefined) : Promise.resolve(new Response("{}", { status: 200 }));
    });
    const back = puttingBack();
    const api = createClient<Paths, Code>({ turns: back });
    const call = (mobile: string, ahead?: true) => api.post("/api/auth/otp", { body: { mobile }, ahead });
    void back.anew(() => call("9810000001"));
    void call("9810000002");
    await call("9810000003", true);
    expect(sent.map((body) => body.includes("9810000002"))).toEqual([false, false]);
    expect(sent[1]).toContain("9810000003");
  });

  it("waits for one that puts a value back to be answered, which its own second does not, nor a call that only looks", async () => {
    const sent: string[] = [];
    const answers: (() => void)[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      sent.push(typeof init.body === "string" ? init.body : "read");
      return new Promise((give) => {
        answers.push(() => {
          give(json(202, { challenge_id: "c" }));
        });
      });
    });
    const back = puttingBack();
    const api = createClient<Paths, Code>({ keyWrites: true, turns: back });
    const send = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
    const undo = back.anew(async () => {
      await send("1");
      await send("2");
    });
    const others = [send("3"), send("4")];
    void api.get("/api/visits/{id}", { path: { id: "v1" } });
    void api.post("/api/auth/otp", { body: { mobile: "5" }, looks: true });
    await vi.waitFor(() => {
      expect(sent).toEqual(['{"mobile":"1"}', "read", '{"mobile":"5"}']);
    });
    answers[0]?.();
    await vi.waitFor(() => {
      expect(sent).toHaveLength(6);
    });
    expect(sent.slice(3).sort()).toEqual(['{"mobile":"2"}', '{"mobile":"3"}', '{"mobile":"4"}']);
    for (const answer of answers) answer();
    await Promise.all([undo, ...others]);
  });

  it("waits for all that one Undo sends at once, whichever is answered first", async () => {
    const answers: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise((give) => {
          answers.push(() => {
            give(json(202, { challenge_id: "c" }));
          });
        }),
    );
    const back = puttingBack();
    const api = createClient<Paths, Code>({ keyWrites: true, turns: back });
    const send = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
    const undo = back.anew(() => Promise.all([send("1"), send("2")]));
    const later = send("3");
    answers[1]?.();
    await new Promise((done) => setTimeout(done, 0));
    expect(answers).toHaveLength(2);
    answers[0]?.();
    await vi.waitFor(() => {
      expect(answers).toHaveLength(3);
    });
    answers[2]?.();
    await Promise.all([undo, later]);
  });

  it("goes as a new one from a row's save, whose own key is kept for the same sent again", async () => {
    const sent: Sent[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return Promise.reject(new TypeError("lost"));
    });
    const back = puttingBack();
    const api = createClient<Paths, Code>({ keyWrites: true, turns: back });
    const save = () => api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    await save();
    await back.fresh(save);
    await save();
    const [lost, anew, again] = sent.map(keyOf);
    expect([anew === lost, again === anew]).toEqual([false, true]);
  });

  it("asked for again while it is out is sent once and shares its answer, and is sent again after", async () => {
    const sent = answering(() => json(202, { challenge_id: "c" }));
    const api = createClient<Paths, Code>({ keyWrites: true });
    const otp = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
    const [first, second] = await Promise.all([otp("9810000001"), otp("9810000001"), otp("9810000002")]);
    expect(second).toEqual(first);
    expect(sent.map((each) => each.init.body)).toEqual(['{"mobile":"9810000001"}', '{"mobile":"9810000002"}']);
    await otp("9810000001");
    expect(sent).toHaveLength(3);
  });

  it("is sent again after another, though the first is still out, so a switch pressed back and forth ends as pressed", async () => {
    const sent = answering(() => json(202, { challenge_id: "c" }));
    const api = createClient<Paths, Code>({ keyWrites: true });
    const press = (mobile: string) => api.post("/api/auth/otp", { body: { mobile } });
    await Promise.all([press("9810000001"), press("9810000002"), press("9810000001")]);
    expect(sent.map((each) => each.init.body)).toEqual([
      '{"mobile":"9810000001"}',
      '{"mobile":"9810000002"}',
      '{"mobile":"9810000001"}',
    ]);
    expect(new Set(sent.map(keyOf)).size).toBe(3);
  });

  it.each([
    { order: "before the later one is answered", first: [0, 2] },
    { order: "after the later one is answered", first: [2, 0] },
  ])("lost $order keeps its key, which the same one sent since does not take", async ({ first }) => {
    const sent: Sent[] = [];
    const ends: ((lost: boolean) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      (url: string, init: RequestInit) =>
        new Promise<Response>((give, lose) => {
          sent.push({ url, init });
          ends.push((lost) => {
            if (lost) lose(new TypeError("lost"));
            else give(json(202, { challenge_id: "c" }));
          });
        }),
    );
    const api = createClient<Paths, Code>({ keyWrites: true });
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
    const [lost, , later, sentAgain] = sent.map(keyOf);
    expect([sentAgain === lost, later === lost]).toEqual([true, false]);
  });

  it("is sent each time by a client that keys none, and where it carries a file or headers of its own", async () => {
    const sent = answering(() => json(202, { challenge_id: "c" }));
    const plain = createClient<Paths, Code>();
    const body = { mobile: "9810000001" };
    await Promise.all([plain.post("/api/auth/otp", { body }), plain.post("/api/auth/otp", { body })]);
    expect(sent).toHaveLength(2);
    const api = createClient<Paths, Code>({ keyWrites: true });
    await Promise.all([
      api.request("PUT", "/api/photos/a", { body: new Blob(["one"]) }),
      api.request("PUT", "/api/photos/a", { body: new Blob(["two"]) }),
      api.post("/api/auth/otp", { body, headers: { "Mm-Event-Id": "a" } }),
      api.post("/api/auth/otp", { body, headers: { "Mm-Event-Id": "b" } }),
    ]);
    expect(sent).toHaveLength(6);
  });
});

describe("a write on its way", () => {
  // A cohort's panel asks whom its message would reach as it opens: told as a write, it could not be left meanwhile.
  it("is not one that asks what it would do, with confirm false, but is the same call that does it", async () => {
    const told: string[] = [];
    const taken: string[] = [];
    answering(() => json(200, {}));
    const api = createClient<Paths, Code>({
      keyWrites: true,
      onSending: () => {
        told.push("sent");
        return () => told.push("answered");
      },
      onWrite: () => taken.push("taken"),
    });
    const send = (confirm: boolean) => api.request("POST", "/api/cohorts/1/sends", { json: { confirm } });
    await send(false);
    expect([told, taken]).toEqual([[], []]);
    await send(true);
    expect([told, taken]).toEqual([["sent", "answered"], ["taken"]]);
  });

  it("is told as it goes and once it is answered, refused or lost; a read, or a call that only looks, never", async () => {
    const told: string[] = [];
    const answers = [
      () => Promise.resolve(json(202, { challenge_id: "c" })),
      () => Promise.resolve(refusal(400, "invalid_request")),
      () => Promise.reject(new TypeError("lost")),
    ];
    vi.stubGlobal("fetch", () => (answers.shift() ?? (() => Promise.resolve(json(200, { id: "v1" }))))());
    const api = createClient<Paths, Code>({
      onSending: () => {
        told.push("sent");
        return () => told.push("answered");
      },
    });
    const otp = () => api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    await otp();
    await otp();
    await otp();
    expect(told).toEqual(["sent", "answered", "sent", "answered", "sent", "answered"]);
    await api.get("/api/visits/{id}", { path: { id: "v1" } });
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" }, looks: true });
    expect(told).toHaveLength(6);
  });
});

describe("a session that has ended", () => {
  it("is heard in one place, with the API’s code, whichever call met it", async () => {
    const heard: string[] = [];
    answering(() => refusal(401, "unauthorized"));
    const client = createClient<Paths, Code>({ onSessionEnded: (code) => heard.push(code) });
    const answer = await client.get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toMatchObject({ ok: false, status: 401, code: "unauthorized" });
    expect(heard).toEqual(["unauthorized"]);
  });

  it("is not heard for any other refusal", async () => {
    const heard: string[] = [];
    answering(() => refusal(404, "not_found"));
    await createClient<Paths, Code>({ onSessionEnded: (code) => heard.push(code) }).get("/api/visits/{id}", {
      path: { id: "a" },
    });
    expect(heard).toEqual([]);
  });

  it("can be told apart by the app, as the console tells Access’s redirect to its login", async () => {
    const heard: string[] = [];
    answering(() => Response.redirect("https://team.cloudflareaccess.com/login", 302));
    const client = createClient<Paths, Code>({
      redirect: "manual",
      sessionEnded: (response) => response.status === 302,
      onSessionEnded: (code) => heard.push(code),
    });
    const answer = await client.get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toMatchObject({ ok: false, code: "unknown" });
    expect(heard).toEqual(["unknown"]);
  });
});

/** Access's redirect to its login page, as a call that does not follow it receives it. */
function accessRedirect(): Response {
  const response = new Response(null, {
    status: 302,
    headers: { Location: "https://team.cloudflareaccess.com/login" },
  });
  Object.defineProperty(response, "type", { value: "opaqueredirect" });
  return response;
}

describe("a call Access sent to its login page, its sign-in run out", () => {
  it("is not followed, is heard where the app asks, and is no connection, so nothing counts it as refused", async () => {
    let lapsed = 0;
    let unreached = 0;
    const sent = answering(accessRedirect);
    const client = createClient<Paths, Code>({
      onAccessLapsed: () => (lapsed += 1),
      onUnreached: () => (unreached += 1),
    });
    const answer = await client.post("/api/auth/otp", { body: { mobile: "9810000000" } });
    expect(sent[0]?.init.redirect).toBe("manual");
    expect(answer).toEqual({ ok: false, status: 0, code: "offline", fields: [], moved: null, requestId: null });
    expect([lapsed, unreached]).toEqual([1, 1]);
  });

  it("is followed, as any redirect is, by a client that does not listen for it", async () => {
    const sent = answering(() => json(200, { id: "a" }));
    await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(sent[0]?.init.redirect).toBeUndefined();
  });
});

describe("no connection", () => {
  it("is a call that never reached the API", async () => {
    let unreached = 0;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    const client = createClient<Paths, Code>({ onUnreached: () => (unreached += 1) });
    const answer = await client.get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toEqual({ ok: false, status: 0, code: "offline", fields: [], moved: null, requestId: null });
    expect(unreached).toBe(1);
  });

  it("is an answer that is not the API’s, rather than a page left loading for ever", async () => {
    // A Wi-Fi sign-in page, answering 200 with HTML in place of the API.
    answering(() => new Response("<html>Log in to the Wi-Fi</html>", { status: 200 }));
    const answer = await createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } });
    expect(answer).toMatchObject({ ok: false, status: 0, code: "offline" });
  });

  it("is a signal that never answers, given up on after the app’s patience", async () => {
    neverAnswering();
    const client = createClient<Paths, Code>({ patience: { read: 4_000, write: 9_000 } });
    const answer = client.get("/api/visits/{id}", { path: { id: "a" } });
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await answer).toMatchObject({ ok: false, code: "offline" });
  });

  it("is an answer whose body never ends, given up on after the same patience, a file’s as well", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      // Headers at once, then a body that stalls until the call gives up on it.
      const body = new ReadableStream({
        start(controller) {
          init.signal?.addEventListener("abort", () => {
            controller.error(new DOMException("gave up", "AbortError"));
          });
        },
      });
      return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "application/json" } }));
    });
    const client = createClient<Paths, Code>({ patience: { read: 4_000, write: 9_000 } });
    const answer = settled(client.get("/api/visits/{id}", { path: { id: "a" } }));
    const file = settled(client.request("GET", "/api/visits/a/document", { file: true }));
    await vi.advanceTimersByTimeAsync(3_999);
    expect([answer.value, file.value]).toEqual([undefined, undefined]);
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.value).toMatchObject({ ok: false, code: "offline" });
    expect(file.value).toMatchObject({ ok: false, code: "offline" });
  });

  it("waits a write’s patience for anything but a GET", async () => {
    neverAnswering();
    const client = createClient<Paths, Code>({ patience: { read: 4_000, write: 9_000 } });
    const answer = settled(client.post("/api/auth/otp", { body: { mobile: "9810000001" } }));
    await vi.advanceTimersByTimeAsync(8_999);
    expect(answer.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.value).toMatchObject({ ok: false, code: "offline" });
  });

  it("waits a call’s own patience, where it names one, in place of the client’s", async () => {
    neverAnswering();
    const client = createClient<Paths, Code>({ patience: { read: 4_000, write: 9_000 } });
    const answer = settled(client.request("PUT", "/api/upload", { body: "jpeg", patience: 60_000 }));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(answer.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.value).toMatchObject({ ok: false, code: "offline" });
  });

  // An app that sets no patience no longer waits as long as the browser does.
  it("is given up on after a minute when the app sets no patience", async () => {
    neverAnswering();
    const answer = settled(createClient<Paths, Code>().get("/api/visits/{id}", { path: { id: "a" } }));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(answer.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(answer.value).toMatchObject({ ok: false, code: "offline" });
  });
});

/** A fetch that never answers until it is given up on, on the test's own clock. */
function neverAnswering(): void {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new DOMException("gave up", "AbortError"));
        });
      }),
  );
}

/** A call's answer once it has one, so a test can see it has none yet. */
function settled<T>(call: Promise<T>): { value: T | undefined } {
  const seen: { value: T | undefined } = { value: undefined };
  void call.then((value) => {
    seen.value = value;
  });
  return seen;
}

describe("every answer that reached the API", () => {
  it("is shown to the app once read, as the client app sets its clock and the technician app its signal", async () => {
    const seen: number[] = [];
    answering(() => json(200, { id: "a" }));
    await createClient<Paths, Code>({ onAnswer: (response) => seen.push(response.status) }).get("/api/visits/{id}", {
      path: { id: "a" },
    });
    expect(seen).toEqual([200]);
  });
});

// Checked when the tests are type-checked (npm run typecheck), not when they run.
describe("the types each call is given and answers with", () => {
  it("are the document’s", () => {
    expectTypeOf<PathOf<Paths, "get">>().toEqualTypeOf<"/api/visits/{id}" | "/api/availability">();
    expectTypeOf<Success<OperationAt<Paths, "/api/visits/{id}", "get">>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<Success<OperationAt<Paths, "/api/auth/logout", "post">>>().toEqualTypeOf<null>();
    expectTypeOf<CallOptions<OperationAt<Paths, "/api/auth/otp", "post">>>()
      .toHaveProperty("body")
      .toEqualTypeOf<{ mobile: string }>();
    expectTypeOf<CallOptions<OperationAt<Paths, "/api/visits/{id}", "get">>>()
      .toHaveProperty("path")
      .toEqualTypeOf<{ id: string }>();
  });

  it("answer a refusal with one of the document’s codes, or the client’s own", () => {
    type Refused = Extract<Answer<unknown, Code>, { ok: false }>["code"];
    expectTypeOf<Refused>().toEqualTypeOf<Code | "offline" | "unconfirmed" | "unknown">();
  });
});

describe("what the screens read", () => {
  it("shares one answer between two screens asking the same while it is out, and asks again after", async () => {
    const sent = answering(() => json(200, { id: "v1" }));
    const api = createClient<Paths, Code>();
    const [first, second] = await Promise.all([
      api.get("/api/visits/{id}", { path: { id: "v1" } }),
      api.get("/api/visits/{id}", { path: { id: "v1" } }),
    ]);
    expect(sent).toHaveLength(1);
    expect(second).toEqual(first);
    await api.get("/api/visits/{id}", { path: { id: "v1" } });
    expect(sent).toHaveLength(2);
  });

  it("is read again once a write is answered, though a read from before it is still out", async () => {
    const held: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Promise.resolve(json(202, { challenge_id: "c" }))
        : new Promise<Response>((resolve) => held.push(resolve)),
    );
    const api = createClient<Paths, Code>();
    const visit = () => api.get("/api/visits/{id}", { path: { id: "v1" } });
    const before = visit();
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    const after = visit();
    expect(held).toHaveLength(2);
    held[1]?.(json(200, { id: "after" }));
    held[0]?.(json(200, { id: "before" }));
    expect(await after).toMatchObject({ body: { id: "after" } });
    expect(await before).toMatchObject({ body: { id: "before" } });
  });

  it("tells the app of each write the API took, and of no read, refusal or call that only looks", async () => {
    let writes = 0;
    const answers = [
      json(202, { challenge_id: "c" }),
      refusal(400, "invalid_request"),
      json(200, { id: "v1" }),
      json(200, { photos: [] }),
    ];
    answering(() => answers.shift() ?? json(200, {}));
    const api = createClient<Paths, Code>({
      onWrite: () => {
        writes += 1;
      },
    });
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    await api.post("/api/auth/otp", { body: { mobile: "9810000001" } });
    await api.get("/api/visits/{id}", { path: { id: "v1" } });
    await api.request("POST", "/api/clients/c1/photos/view", { json: {}, looks: true });
    expect(writes).toBe(1);
  });
});
