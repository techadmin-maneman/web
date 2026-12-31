// Whatever call the API refuses because a visit is not this technician's, the phone's copies of it go
// (apps/tech/src/api.ts, `hears`). Gone over from the API's own document, so a call added later is held to it unasked: one
// whose "not found" can only mean that takes the copies itself; any other has the visit's card asked, which decides.

import "fake-indexeddb/auto";
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../apps/tech/src/api.ts";
import { wipe } from "../../apps/tech/src/store/db.ts";
import { keepDay, keepJob, keptDay, keptJob } from "../../apps/tech/src/store/jobs.ts";
import { card, JOB_ID, jobsToday, NOTHING_DONE, todayInIndia } from "../../e2e/tech/fixtures.ts";
import { contractChecked, spoiltOnItsWay } from "./contract-fetch.ts";
import { answered } from "./render-hook.ts";

const TODAY = todayInIndia();
const THEIRS = card(TODAY, NOTHING_DONE);
const CARD = "/api/tech/jobs/{id}";

interface Answers {
  readonly responses: Readonly<Record<string, { readonly description?: string; readonly content?: unknown }>>;
}
const document = JSON.parse(readFileSync("docs/openapi-tech.json", "utf8")) as {
  paths: Record<string, Record<string, Answers>>;
};
/** The codes the document gives a refusal. */
const codesOf = (refused: { readonly content?: unknown } | undefined): readonly string[] =>
  (/"code":\{[^}]*"enum":(\[[^\]]*\])/.exec(JSON.stringify(refused?.content ?? null))?.[1] ?? "")
    .split(/[^a-z_]+/)
    .filter((code) => code !== "");
/** Every call on a visit, with what the document says of each refusal; the card itself, which decides, apart. */
const CALLS = Object.entries(document.paths)
  .filter(([path]) => path.startsWith(`${CARD}/`))
  .flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, { responses }]) => ({
      name: `${method.toUpperCase()} ${path}`,
      method: method.toUpperCase(),
      path: path.replace("{id}", JOB_ID).replace(/\{\w+\}/g, "x"),
      notFound: responses["404"]?.description,
      conflicts: codesOf(responses["409"]),
    })),
  );
const NOT_FOUND = CALLS.filter(({ notFound }) => notFound !== undefined);
/** The document's words for a visit that is not theirs, and nothing after them. */
const ONLY_NOT_THEIRS = /^not_found: no such (?:job|visit)(?: of this technician's|, or never this technician's)$/;

const refusal = (status: number, code: string, fields: readonly string[] = []) =>
  Response.json({ error: { code, request_id: "r", fields } }, { status });
const given = () => Response.json(THEIRS);
const notTheirs = () => refusal(404, "not_found");
const failing = () => refusal(503, "unavailable");

const fake = { call: notTheirs, card: failing, cardReads: 0 };
beforeEach(async () => {
  Object.assign(fake, { call: notTheirs, card: failing, cardReads: 0 });
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url) => {
      if (!url.endsWith(`/jobs/${JOB_ID}`)) return fake.call();
      fake.cardReads += 1;
      return fake.card();
    }),
  );
  await keepDay(TODAY, jobsToday(TODAY));
  await keepJob(THEIRS);
});
afterEach(async () => {
  await turns();
  vi.unstubAllGlobals();
  await wipe();
});

async function turns(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await answered();
}

/** The call made, whatever its method: what is heard goes by its path. */
async function ask(path: string, method = "POST"): Promise<void> {
  // The app's one call that takes any path is a write: it goes on by the method the document has for the path.
  const checked = globalThis.fetch;
  const sending = vi.spyOn(globalThis, "fetch");
  sending.mockImplementationOnce((url, init) => checked(url, { ...init, method }));
  await api.send(path.replace("/api", ""), {}, { eventId: "e", startsAt: null });
  await turns();
  sending.mockRestore();
}

/** Whether the phone holds the visit: its card and its row, which go together. */
async function isHeld(): Promise<boolean> {
  const listed = (await keptDay(TODAY))?.some(({ id }) => id === JOB_ID);
  const held = (await keptJob(JOB_ID)) !== null;
  expect(listed).toBe(held);
  return held;
}

it("finds the document's calls on a visit", () => {
  expect(CALLS.filter(({ conflicts }) => conflicts.includes("superseded")).length).toBeGreaterThan(10);
  expect(NOT_FOUND.length).toBeGreaterThan(30);
  expect(NOT_FOUND.filter(({ notFound }) => ONLY_NOT_THEIRS.test(notFound ?? "")).length).toBeGreaterThan(15);
});

describe("a call on a visit answered “not found”", () => {
  it.each(NOT_FOUND)("$name", async ({ path, method, notFound }) => {
    if (ONLY_NOT_THEIRS.test(notFound ?? "")) {
      await ask(path, method);
      expect(await isHeld(), "it can only mean the visit is not theirs").toBe(false);
      expect(fake.cardReads).toBe(0);
      return;
    }
    fake.card = given;
    await ask(path, method);
    expect(await isHeld(), "the card is theirs").toBe(true);
    fake.card = failing;
    await ask(path, method);
    expect(await isHeld(), "the card did not answer").toBe(true);
    // Asked again with the next good answer, whatever it is to.
    Object.assign(fake, { call: () => new Response(null, { status: 204 }), card: notTheirs });
    await ask("/api/tech/auth/logout");
    expect(await isHeld(), "the card is not theirs").toBe(false);
  });
});

describe("a call on a visit answered as changed", () => {
  it.each(CALLS.filter(({ conflicts }) => conflicts.length > 0))("$name", async ({ path, method, conflicts }) => {
    fake.card = given;
    for (const code of conflicts) {
      fake.call = () => refusal(409, code, ["status", "time"]);
      await ask(path, method);
    }
    fake.call = () => spoiltOnItsWay(409);
    await ask(path, method);
    expect(fake.cardReads).toBe(conflicts.length + 1);
    expect(await isHeld()).toBe(true);
    if (!conflicts.includes("superseded")) return;

    fake.call = () => refusal(409, "superseded", ["technician"]);
    await ask(path, method);
    expect(fake.cardReads).toBe(conflicts.length + 1);
    expect(await isHeld()).toBe(false);
  });

  it("takes the copies by the card, where the visit was given away and closed", async () => {
    Object.assign(fake, { call: () => refusal(409, "already_closed"), card: notTheirs });
    await ask(`/api/tech/jobs/${JOB_ID}/door-photo/upload-url`);
    expect(await isHeld()).toBe(false);
  });
});

describe("a refusal that names no visit", () => {
  it.each([
    ["/api/tech/photos/t", "PUT"],
    ["/api/tech/pieces/lookup", "GET"],
    ["/api/tech/sos/s/position", "POST"],
  ])("%s", async (path, method) => {
    await ask(path, method);
    expect(fake.cardReads).toBe(0);
    expect(await isHeld()).toBe(true);
  });

  it("of the door's photograph, has the card asked: its link lapsed, or the visit is another's", async () => {
    fake.card = given;
    await api.uploadDoor(JOB_ID, "/api/tech/door-photos/t", new Blob(["door"]));
    await turns();
    expect(await isHeld()).toBe(true);
    fake.card = notTheirs;
    await api.uploadDoor(JOB_ID, "/api/tech/door-photos/t", new Blob(["door"]));
    await turns();
    expect(await isHeld()).toBe(false);
  });

  it("nor does a page that is not the API's, in the card's place", async () => {
    fake.card = () => spoiltOnItsWay(404);
    await api.job(JOB_ID);
    await ask(`/api/tech/jobs/${JOB_ID}/client-history`, "GET");
    expect(await isHeld()).toBe(true);
  });
});

describe("answers that crossed", () => {
  /** Each call waits until it is told, and is answered as it is then set. */
  function held(): (() => void)[] {
    const out: (() => void)[] = [];
    const wait = (url: string) =>
      new Promise<Response>((resolve) => {
        out.push(() => {
          resolve(url.endsWith(`/jobs/${JOB_ID}`) ? fake.card() : fake.call());
        });
      });
    vi.stubGlobal("fetch", contractChecked("tech", wait));
    return out;
  }
  const next = async (out: (() => void)[]) => {
    out.shift()?.();
    await turns();
  };

  it("a refusal sent before the visit was given, and heard after, is settled by the card", async () => {
    const out = held();
    fake.call = notTheirs;
    const refused = ask(`/api/tech/jobs/${JOB_ID}/position`);
    fake.card = given;
    const card = api.job(JOB_ID);
    out.reverse();
    await next(out);
    await card;
    await next(out);
    await refused;
    expect(await isHeld()).toBe(true);
    expect(out, "the card, asked").toHaveLength(1);
    await next(out);
    expect(await isHeld()).toBe(true);
  });

  it("a visit given by an answer sent before it was refused stays refused, until the card says", async () => {
    const out = held();
    fake.card = given;
    const old = api.job(JOB_ID);
    fake.card = notTheirs;
    // Refused by a read, as a write's answer has every read asked for anew.
    const refused = api.clientHistory(JOB_ID);
    out.reverse();
    await next(out);
    await refused;
    expect(await isHeld(), "not known until the card, asked on its own, says").toBe(true);
    out.reverse();
    await next(out);
    expect(await isHeld()).toBe(false);
    // The older answer, shared by one who asks for the card only now.
    const shared = api.job(JOB_ID);
    fake.card = given;
    await next(out);
    fake.card = notTheirs;
    expect(await old).toBe(await shared);
    await keepJob(THEIRS);
    expect(await isHeld()).toBe(false);
    expect(out, "the card, asked again").toHaveLength(1);
    await next(out);
    expect(await isHeld()).toBe(false);
  });

  it("has a visit's card out once at a time, however many answers leave it open", async () => {
    const out = held();
    const asked = [api.clientHistory(JOB_ID), api.options(JOB_ID)];
    await next(out);
    await next(out);
    await Promise.all(asked);
    expect(out, "the card, once").toHaveLength(1);
    fake.card = notTheirs;
    await next(out);
    expect(await isHeld()).toBe(false);
  });

  it("one asked for before a sign-out says nothing to whoever signs in next", async () => {
    const out = held();
    const refused = ask(`/api/tech/jobs/${JOB_ID}/position`);
    await wipe();
    await keepDay(TODAY, jobsToday(TODAY));
    await keepJob(THEIRS);
    await next(out);
    await refused;
    expect(await isHeld()).toBe(true);
    expect(out).toHaveLength(0);
  });
});

it("is heard in one place: no page, sheet or loader lets a visit go", () => {
  const files = readdirSync("apps/tech/src", { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => /\.tsx?$/.test(file));
  const callers = files.filter((file) => readFileSync(`apps/tech/src/${file}`, "utf8").includes("heedRefusal("));
  expect(callers.sort()).toEqual(["api.ts", "store/jobs.ts"]);
});
