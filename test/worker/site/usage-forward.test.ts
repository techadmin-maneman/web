// PostHog's calls, made to our own hosts and forwarded to its EU hosts (src/routes/public/usage-forward.ts): the
// visitor's address passed on, their cookies kept back, and PostHog's never set. Only the four calls the library
// makes are forwarded; the stand-in local and staging use answers them itself; an address is held to a rate on its own
// binding, never on D1.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { USAGE_PATHS, USAGE_STUB_CONFIG } from "../../../src/config/usage.ts";
import { appFor, captureLogs, fakeDependencies, fakeFetch, json, markDatabase, request } from "../helpers.ts";

const ORIGIN = "https://maneman.test";
const TOKEN = "phc_t573Jn6kWt9jKXEGVgwzWSSvG4j4EU2LnEbyfLVHn8ZY";
const BATCH = new TextEncoder().encode("a gzipped batch, as the library sends it");

let logs: ReturnType<typeof captureLogs>;

beforeEach(async () => {
  await markDatabase();
  logs = captureLogs();
});

/** PostHog's hosts, faked: each answers as PostHog does, and the forwarder's calls are kept. */
function posthog(answer: () => Response = () => json({ status: 1 })) {
  return fakeFetch({ "https://eu.i.posthog.com/": answer, "https://eu-assets.i.posthog.com/": answer });
}

function forwarder(mode: "posthog" | "stub" | "none", fetched = posthog(), surface: "public" | "client" = "public") {
  return appFor("local", fakeDependencies({ fetch: fetched.fetch }), {}, surface, { POSTHOG_PROVIDER: mode });
}

const post = (body: BodyInit = BATCH, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { Origin: ORIGIN, "Content-Type": "text/plain", "CF-Connecting-IP": "203.0.113.9", ...headers },
  body,
});

const countersWritten = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM counters").first<{ n: number }>())?.n ?? 0;

describe("the usage forwarder", () => {
  it("forwards to PostHog's EU host with the visitor's address and no cookie", async () => {
    const fetched = posthog(
      () => new Response('{"status":1}', { headers: { "Content-Type": "application/json", "Set-Cookie": "ph=1" } }),
    );
    const answer = await request(
      forwarder("posthog", fetched),
      "/api/usage/e/?compression=gzip-js",
      post(BATCH, { Cookie: "mm_session=x", "User-Agent": "a phone" }),
    );
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ status: 1 });
    expect(answer.headers.get("set-cookie")).toBeNull();
    const [sent] = fetched.calls;
    expect(fetched.calls).toHaveLength(1);
    expect(sent?.method).toBe("POST");
    expect(sent?.url).toBe("https://eu.i.posthog.com/e/?compression=gzip-js");
    expect(sent?.headers.get("cookie")).toBeNull();
    expect(sent?.headers.get("x-forwarded-for")).toBe("203.0.113.9");
    expect(sent?.headers.get("content-type")).toBe("text/plain");
    expect(sent?.body).toBe(new TextDecoder().decode(BATCH));
  });

  it("keeps a robot's batch from PostHog, and answers it as if it were sent", async () => {
    const fetched = posthog();
    const fromMeta = { ...post(), cf: { asn: 32934 } };
    const answer = await request(forwarder("posthog", fetched), "/api/usage/e/", fromMeta);
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ status: 1 });
    expect(fetched.calls).toEqual([]);
  });

  it("forwards a recording's batch to the same host", async () => {
    const fetched = posthog();
    expect((await request(forwarder("posthog", fetched), "/api/usage/s/", post())).status).toBe(200);
    expect(fetched.calls.map((call) => call.url)).toEqual(["https://eu.i.posthog.com/s/"]);
  });

  // Production's first visits lost every click: PostHog's settings name an address for events, which was a 404 here.
  it("forwards a batch sent where PostHog's settings ask for events, once the page has read them", async () => {
    const fetched = posthog();
    expect((await request(forwarder("posthog", fetched), "/api/usage/i/v0/e/", post())).status).toBe(200);
    expect(fetched.calls.map((call) => call.url)).toEqual(["https://eu.i.posthog.com/i/v0/e/"]);
  });

  it("forwards each address the settings name, which the stand-in's name as PostHog's do", () => {
    const posts = USAGE_PATHS.filter(({ method }) => method === "post").map(({ path }) => path);
    expect(posts).toContain(USAGE_STUB_CONFIG.analytics.endpoint);
    expect(posts).toContain(USAGE_STUB_CONFIG.sessionRecording.endpoint);
  });

  // Another site could point its own PostHog at our host, to get past ad blockers: its pages say where they are.
  it("refuses another site's pages, and takes our own and a call that names no page", async () => {
    const fetched = posthog();
    const app = forwarder("posthog", fetched);
    const elsewhere = { Origin: "https://elsewhere.example", "Sec-Fetch-Site": "cross-site" };

    const refused = await request(app, "/api/usage/e/", post(BATCH, elsewhere));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ error: { code: "forbidden_origin" } });
    expect((await request(app, `/api/usage/array/${TOKEN}/config`, { headers: elsewhere })).status).toBe(403);
    // A browser too old to say which site it is on still names the page's origin.
    expect((await request(app, "/api/usage/e/", post(BATCH, { Origin: "https://elsewhere.example" }))).status).toBe(
      403,
    );
    expect(fetched.calls).toEqual([]);

    expect((await request(app, "/api/usage/e/", post())).status).toBe(200);
    const { Origin: _ours, ...noPage } = post().headers as Record<string, string>;
    expect((await request(app, "/api/usage/e/", { ...post(), headers: noPage })).status).toBe(200);
    // Our own page, reached through a server that passes /api/* on under the API's own host, as the site's is locally.
    const passedOn = { Origin: "http://127.0.0.1:4321", "Sec-Fetch-Site": "same-origin" };
    expect((await request(app, "/api/usage/e/", post(BATCH, passedOn))).status).toBe(200);
    expect(fetched.calls).toHaveLength(3);
  });

  it("asks PostHog's assets host for the project's settings", async () => {
    const fetched = posthog(() => json(USAGE_STUB_CONFIG));
    const answer = await request(forwarder("posthog", fetched), `/api/usage/array/${TOKEN}/config`);
    expect(answer.status).toBe(200);
    expect(fetched.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET https://eu-assets.i.posthog.com/array/${TOKEN}/config`,
    ]);
  });

  it.each([
    "/api/usage/static/recorder.js",
    "/api/usage/api/projects/384810/persons/",
    `/api/usage/array/${TOKEN}/config.js`,
    "/api/usage/flags/",
  ])("refuses %s", async (path) => {
    const fetched = posthog();
    expect((await request(forwarder("posthog", fetched), path)).status).toBe(404);
    expect((await request(forwarder("posthog", fetched), path, post())).status).toBe(404);
    expect(fetched.calls).toEqual([]);
  });

  it("forwards nothing where PostHog is the stub, and answers the recording config", async () => {
    const fetched = posthog();
    const app = forwarder("stub", fetched);
    const config = await request(app, "/api/usage/array/phc_not_sent/config");
    expect(await config.json()).toEqual(USAGE_STUB_CONFIG);
    const sent = await request(app, "/api/usage/s/", post());
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ status: 1 });
    expect(fetched.calls).toEqual([]);
  });

  it("answers nothing where PostHog is switched off", async () => {
    const fetched = posthog();
    expect((await request(forwarder("none", fetched), "/api/usage/e/", post())).status).toBe(404);
    expect(fetched.calls).toEqual([]);
  });

  it("refuses a body over 1 MiB", async () => {
    const fetched = posthog();
    const answer = await request(forwarder("posthog", fetched), "/api/usage/s/", post(new Uint8Array(1_048_577)));
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["body"] } });
    expect(fetched.calls).toEqual([]);
  });

  // A sender may leave the length out: the forwarder stops reading once the bytes pass the cap, so a long body never
  // fills the Worker's memory.
  it("stops reading a body sent without its length once it passes 1 MiB", async () => {
    const fetched = posthog();
    let read = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (read >= 8 * 1_048_576) {
          controller.close();
          return;
        }
        read += 65_536;
        controller.enqueue(new Uint8Array(65_536));
      },
    });

    const answer = await request(forwarder("posthog", fetched), "/api/usage/s/", post(endless));

    expect(answer.status).toBe(400);
    expect(read).toBeLessThan(2 * 1_048_576);
    expect(fetched.calls).toEqual([]);
  });

  it("takes the app's posts with no session", async () => {
    const fetched = posthog();
    const answer = await request(forwarder("posthog", fetched, "client"), "/api/usage/e/", post());
    expect(answer.status).toBe(200);
    expect(fetched.calls).toHaveLength(1);
  });

  it("answers 429 once the rate limit binding refuses an address, and writes nothing to D1", async () => {
    const fetched = posthog();
    const keys: string[] = [];
    const refusing = {
      limit: ({ key }: { key: string }) => {
        keys.push(key);
        return Promise.resolve({ success: false });
      },
    };
    const before = await countersWritten();
    const answer = await request(forwarder("posthog", fetched), "/api/usage/e/", post(), {
      USAGE_FORWARD_LIMIT: refusing,
    });
    expect(answer.status).toBe(429);
    expect(fetched.calls).toEqual([]);
    expect(await countersWritten()).toBe(before);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("203.0.113.9");
  });

  it("answers unavailable when PostHog does not answer, in one line that holds no address", async () => {
    const fetched = posthog(() => {
      throw new Error("connection reset reaching https://eu.i.posthog.com/e/?ip=203.0.113.9");
    });
    const answer = await request(forwarder("posthog", fetched), "/api/usage/e/", post());
    expect(answer.status).toBe(503);
    const failed = logs.lines().filter((line) => line.event === "usage_forward_failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]?.level).toBe("warn");
    expect(JSON.stringify(failed)).not.toContain("posthog.com");
    expect(JSON.stringify(failed)).not.toContain("203.0.113.9");
  });

  it("answers unavailable when PostHog refuses, saying only its status", async () => {
    const fetched = posthog(() => new Response("bad", { status: 400 }));
    expect((await request(forwarder("posthog", fetched), "/api/usage/e/", post())).status).toBe(503);
    expect(logs.lines().filter((line) => line.event === "usage_forward_failed")).toEqual([
      expect.objectContaining({ level: "warn", status: 400 }),
    ]);
  });

  it("logs no request line for a call it forwarded", async () => {
    await request(forwarder("posthog"), "/api/usage/s/", post());
    expect(logs.lines().filter((line) => line.event === "request")).toEqual([]);
  });
});
