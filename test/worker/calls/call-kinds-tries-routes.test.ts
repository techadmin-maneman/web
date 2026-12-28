// The tries of a kind over the console's routes (src/routes/ops/call-kinds.tries.ts): who may ring and who may read, and what
// an approval is refused by. Calls are off here, as they are everywhere today. Everybody in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { appFor, fakeDependencies, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { aKindToTry, ARJUN, DEMO, kindNow, NEHA } from "./trying-a-kind.ts";

let world: Awaited<ReturnType<typeof aKindToTry>>["world"];
let growth: App;
let care: App;
beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ({ world } = await aKindToTry());
  await holdRole(NEHA, "growth");
  await listStaff(ARJUN, []);
  await holdRole(ARJUN, "care_manager");
  await enforce();
  [growth, care] = [opsAs(person(NEHA)), opsAs(person(ARJUN))];
});
const PATH = `/api/call-kinds/${DEMO}`;
const post = (app: App, path: string, body: object) =>
  request(app, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
/** Neha's console where calls are on. */
const opsOn = (dependencies: Parameters<typeof fakeDependencies>[0]) =>
  appFor(
    "local",
    fakeDependencies({
      access: { verify: () => Promise.resolve({ ok: true as const, identity: person(NEHA) }) },
      ...dependencies,
    }),
    {},
    "ops",
  );
const read = async (app: App, query = "") =>
  (await request(app, `${PATH}/tries${query}`)).json<{
    callers: { id: string }[];
    phones: string[];
    latest: object | null;
  }>();
const asked = async () => {
  const { draft, live } = await kindNow();
  const revision = (draft ?? live)?.revision;
  return { id: crypto.randomUUID(), revision, caller: "demo_booking_1", to: NEHA, language: "en" };
};
const codeOf = async (response: Response) => [
  response.status,
  (await response.json<{ error: { code: string } }>()).error.code,
];

it("is read by whoever may read the kind, with the phones for whoever may ring them alone", async () => {
  expect(await read(growth)).toMatchObject({
    phones: [NEHA],
    stands: "nothing_said",
    hours: { opens: 540, closes: 1260 },
  });
  expect((await read(growth)).callers.map(({ id }) => id)).toEqual(
    [1, 2, 3, 4].map((n) => `demo_booking_${String(n)}`),
  );
  expect(await read(care)).toMatchObject({ phones: [], latest: null });
  expect((await request(growth, "/api/call-kinds/no_such_kind/tries")).status).toBe(404);
});

it("says which kind its scores are of: by its newest words, and whether it was retired by then", async () => {
  const live = await kindNow();
  expect(await read(growth)).toMatchObject({ revision: live.live?.revision, retired: false });
  await world.change({ brief: "Ask once." });
  const { draft } = await kindNow();
  expect(draft?.revision).not.toBe(live.live?.revision);
  await env.DB.prepare("UPDATE call_kinds SET retired_by = ?1, retired_at = ?2 WHERE id = 'demo_booking'")
    .bind(NEHA, "2026-12-24T06:00:00.000Z")
    .run();
  expect(await read(growth)).toMatchObject({ revision: draft?.revision, retired: true });
});

it("is rung for the kind's own team alone, and for nobody while calls are off", async () => {
  expect(await codeOf(await post(care, `${PATH}/tries`, await asked()))).toEqual([403, "not_permitted"]);
  expect(await codeOf(await post(growth, `${PATH}/tries`, await asked()))).toEqual([503, "unavailable"]);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_tries").first("n")).toBe(0);
});

it("refuses an approval that names no try read, as an older page sends it, and takes one that names them", async () => {
  await world.change({ brief: "Ask once." });
  const id = crypto.randomUUID();
  await world.ring(id);
  world.ends("call-1", { answers: {} });
  // Read as its drawer has it, before the minute's job has been by.
  const reading = opsOn({ calling: world.provider });
  expect(await read(reading, `?try=${id}`)).toMatchObject({
    latest: { id, state: "scored", score: 100, words: "newest" },
  });
  expect((await read(growth)).callers[0]).toMatchObject({ is: "rung", now: null, next: { id, score: 100 } });
  const revision = (await kindNow()).draft?.revision;
  expect(await codeOf(await post(growth, `${PATH}/approve`, { revision }))).toEqual([409, "superseded"]);
  expect((await post(growth, `${PATH}/approve`, { revision, tries: [id] })).status).toBe(200);
});

it("rings by a caller, an address in capitals as well, and says why it does not", async () => {
  const on = opsOn({
    calling: world.provider,
    callAgents: world.line.keeper,
    now: () => new Date("2026-12-24T06:30:00.000Z"),
  });
  const once = await asked();
  const rung = await post(on, `${PATH}/tries`, { ...once, to: NEHA.toUpperCase() });
  expect([rung.status, await rung.json()]).toEqual([201, { state: "calling" }]);
  const again = async (given: object) => {
    const answer = await post(on, `${PATH}/tries`, { ...once, id: crypto.randomUUID(), ...given });
    const { error } = await answer.json<{ error: { code: string; fields?: string[] } }>();
    return [answer.status, error.code, ...(error.fields ?? [])];
  };
  expect(await again({})).toEqual([409, "in_progress"]);
  expect(await again({ caller: "nobody" })).toEqual([400, "invalid_request", "caller"]);
  expect(await again({ to: ARJUN })).toEqual([400, "invalid_request", "to"]);
  expect(await again({ revision: crypto.randomUUID() })).toEqual([409, "superseded"]);
});
