// The tries of a kind over the console's routes (src/routes/ops/call-tries.ts): who may ring and who may read, and what
// an approval is refused by. Calls are off here, as they are everywhere today. Everybody in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { request } from "../helpers.ts";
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
  await world.minute(2);
  expect(await read(growth, `?try=${id}`)).toMatchObject({
    latest: { id, state: "scored", score: 100, is_newest: true },
  });
  const revision = (await kindNow()).draft?.revision;
  expect(await codeOf(await post(growth, `${PATH}/approve`, { revision }))).toEqual([409, "superseded"]);
  expect((await post(growth, `${PATH}/approve`, { revision, tries: [id] })).status).toBe(200);
});
