// The kinds of call over the console's routes (src/routes/ops/call-kinds.ts): who may read, change and approve whose,
// what each refusal answers, and a kind set up from nothing to approved. Every name and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import type { CallKindShape } from "../../../src/policy/call-kinds.ts";
import { markDatabase, request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const NEHA = "neha.kapoor@maneman.test";
const ARJUN = "arjun.rao@maneman.test";
const MEERA = "meera.iyer@maneman.test";
const DEMO = "/demo_booking";
const LINE = "/calls_to_us";
const WRITTEN = {
  opening_en: "Hello {{1}}, is now a good time?",
  opening_hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?",
  brief: "Find out what they want, then offer a day.",
  voice: "asha",
};

interface Version {
  readonly version: number;
  readonly shape: CallKindShape;
}
interface Kind {
  readonly id: string;
  readonly team: string;
  readonly mine: boolean;
  readonly retired: { by: string } | null;
  readonly live: Version | null;
  readonly draft: Version | null;
  readonly revision: string;
  readonly history: readonly { version: number; approved: { by: string }; changes: object[] | null }[];
}

const send = (app: App, method: string, path: string, body?: object) =>
  request(app, `/api/call-kinds${path}`, {
    method,
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const kindIn = async (response: Response, status = 200): Promise<Kind> => {
  expect(response.status).toBe(status);
  return (await response.json<{ kind: Kind }>()).kind;
};
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [response.status, error.code, ...(error.fields ?? [])];
};
const read = async (app: App, path: string) => kindIn(await request(app, `/api/call-kinds${path}`));
/** A change made over the kind as it stands. */
const move = async (app: App, path: string, act: "" | "/approve" | "/discard" | "/go-back", body: object = {}) =>
  send(app, act === "" ? "PATCH" : "POST", `${path}${act}`, { ...body, revision: (await read(app, path)).revision });

let growth: App;
let care: App;
beforeEach(async () => {
  await markDatabase();
  await listStaff(NEHA, []);
  await holdRole(NEHA, "growth");
  await listStaff(ARJUN, []);
  await holdRole(ARJUN, "care_manager");
  await enforce();
  [growth, care] = [opsAs(person(NEHA)), opsAs(person(ARJUN))];
});

describe("who a kind of call is open to", () => {
  it("is both teams to read, and each its own to change", async () => {
    const list = async (app: App) =>
      await (await request(app, "/api/call-kinds")).json<{ kinds: object[]; teams: string[] }>();
    expect((await list(growth)).teams).toEqual(["growth"]);
    expect((await list(care)).teams).toEqual(["care"]);
    expect((await list(care)).kinds[0]).toEqual({
      id: "demo_booking",
      name: "Demo booking",
      team: "growth",
      retired: false,
      approved: false,
      changed: true,
      missing: ["brief", "opening_en", "opening_hi", "voice"],
      agent: null,
      last_test: null,
    });
    expect([(await read(growth, DEMO)).mine, (await read(care, DEMO)).mine]).toEqual([true, false]);
  });

  it.each([
    ["", {}],
    ["/approve", {}],
    ["/discard", {}],
    ["/go-back", { version: 1 }],
  ] as const)("refuses the other team at PATCH or POST %s", async (act, body) => {
    expect(await errorOf(await move(care, DEMO, act, body))).toEqual([403, "not_permitted"]);
    expect(await errorOf(await move(growth, LINE, act, body))).toEqual([403, "not_permitted"]);
  });

  it("refuses the other team a kind added, retired or brought back", async () => {
    for (const act of ["/retire", "/restore"]) {
      expect(await errorOf(await send(care, "POST", `${DEMO}${act}`))).toEqual([403, "not_permitted"]);
      expect(await errorOf(await send(growth, "POST", `/service_due${act}`))).toEqual([403, "not_permitted"]);
    }
    const added = { name: "Winter offer", team: "growth", copy_from: null };
    expect(await errorOf(await send(care, "POST", "", added))).toEqual([403, "not_permitted"]);
  });

  it.each([
    ["care_agent", 403],
    ["finance", 200],
  ])("is a %s's to read or not by what they may see of Growth, and never to change", async (role, status) => {
    await listStaff(MEERA, []);
    await holdRole(MEERA, role);
    const theirs = opsAs(person(MEERA));
    const { revision } = await read(growth, DEMO);
    for (const path of ["", DEMO]) {
      expect((await request(theirs, `/api/call-kinds${path}`)).status).toBe(status);
    }
    expect(await errorOf(await send(theirs, "PATCH", DEMO, { revision, low_below: 60 }))).toEqual([
      403,
      "not_permitted",
    ]);
  });
});

describe("a kind of call set up", () => {
  it("from nothing, with two answers and three details, then changed as a draft beside it", async () => {
    const { id } = await kindIn(
      await send(growth, "POST", "", { name: "Winter offer", team: "growth", copy_from: null }),
      201,
    );
    const path = `/${id}`;
    expect(await errorOf(await move(growth, path, "/approve"))).toEqual([
      400,
      "invalid_request",
      "brief",
      "opening_en",
      "opening_hi",
      "voice",
    ]);
    const finds = [
      { key: null, name: "Wants the offer", type: "yes_no" },
      { key: null, name: "Time they want", type: "time" },
    ];
    const told = ["area", "language", "first_name"];
    await kindIn(await move(growth, path, "", { ...WRITTEN, finds, told }));
    const approved = await kindIn(await move(growth, path, "/approve"));
    expect(approved).toMatchObject({ draft: null, live: { version: 1 }, history: [{ version: 1, changes: null }] });
    expect(approved.live?.shape.finds.map(({ key }) => key)).toEqual(["wants_the_offer", "time_they_want"]);
    expect(approved.live?.shape.told).toEqual(["first_name", "language", "area"]);

    const changed = await kindIn(await move(growth, path, "", { brief: "Ask one thing at a time." }));
    expect(changed.live?.shape.brief).toBe(WRITTEN.brief);
    expect(changed.draft).toMatchObject({ version: 2, shape: { brief: "Ask one thing at a time." } });
    expect((await kindIn(await move(growth, path, "/approve"))).history).toEqual([
      { version: 2, approved: { by: NEHA, at: expect.any(String) as string }, changes: [{ part: "brief" }] },
      { version: 1, approved: { by: NEHA, at: expect.any(String) as string }, changes: null },
    ]);
    const back = await kindIn(await move(growth, path, "/go-back", { version: 1 }));
    expect(back.draft?.shape.brief).toBe(WRITTEN.brief);
    expect((await kindIn(await move(growth, path, "/discard"))).draft).toBeNull();
  });

  it("names what is wrong, and where", async () => {
    const wrong = async (body: object) => errorOf(await move(growth, DEMO, "", body));
    expect(await wrong({ brief: "Say Rs. 500." })).toEqual([400, "invalid_request", "brief.price"]);
    expect(await wrong({ finds: [{ key: "made_up", name: "A", type: "words" }] })).toEqual([
      400,
      "invalid_request",
      "key",
    ]);
    for (const detail of ["skin_and_allergies", "card", "bank_account"]) {
      expect((await wrong({ told: [detail] })).slice(0, 2)).toEqual([400, "invalid_request"]);
    }
    const twice = { name: "service due", team: "growth", copy_from: null };
    expect(await errorOf(await send(growth, "POST", "", twice))).toEqual([400, "invalid_request", "name.twice"]);
    expect(await errorOf(await send(growth, "POST", "", { ...twice, name: "New", copy_from: "none" }))).toEqual([
      400,
      "invalid_request",
      "copy_from",
    ]);
    expect(await errorOf(await request(growth, "/api/call-kinds/none"))).toEqual([404, "not_found"]);
  });

  it("answers a change or a yes over an older reading with superseded", async () => {
    const { revision } = await read(growth, DEMO);
    await kindIn(await send(growth, "PATCH", DEMO, { ...WRITTEN, revision }));
    expect(await errorOf(await send(growth, "PATCH", DEMO, { low_below: 60, revision }))).toEqual([409, "superseded"]);
    expect(await errorOf(await send(growth, "POST", `${DEMO}/approve`, { revision }))).toEqual([409, "superseded"]);
  });

  it("retires and comes back, and the one that answers our line never does", async () => {
    expect((await kindIn(await send(care, "POST", "/service_due/retire"))).retired?.by).toBe(ARJUN);
    expect(await errorOf(await move(care, "/service_due", "", { low_below: 60 }))).toEqual([409, "not_changeable"]);
    expect((await kindIn(await send(care, "POST", "/service_due/restore"))).retired).toBeNull();
    expect(await errorOf(await send(care, "POST", `${LINE}/retire`))).toEqual([409, "not_changeable"]);
    const { results } = await env.DB.prepare("SELECT id FROM call_kinds WHERE retired_at IS NOT NULL").all();
    expect(results).toEqual([]);
  });
});
