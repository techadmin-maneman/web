// A team's calls and its weeks over the console's routes (src/routes/ops/call-reviews.ts, call-weeks.ts): who has whose,
// what each refusal answers, and a caller kept from a call. Everyone and everything in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { anAddress } from "../fixtures/people.ts";
import { request } from "../helpers.ts";
import { enforce, holdRole, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import { aCallOfAKind, KIND } from "./a-kind-to-call-by.ts";
import { PERSON, run } from "./someone-to-call.ts";

const NEHA = "neha.kapoor@maneman.test";
const line = (key: string) => ({ key, question: `Did it do ${key}?`, yes_when: "It did" });
const SHAPE = { scorecard: ["facts", "asked"].map(line), never: ["Said a price"], low_below: 70 };
const SCORED = {
  lines: { facts: "yes", asked: "no" },
  broken: [],
  why: { lines: { asked: "It let the day go." }, broken: {} },
} as const;
const CALLER = {
  name: "Has to ask at home",
  part: "You have two minutes.\nAsk to be called at 6:30.",
  goes_well: "It agrees",
};

let id: string;
/** Somebody of the Staff list holding one role somewhere. */
const holding = async (role: string, where?: string): Promise<App> => {
  await listStaff(NEHA, []);
  await holdRole(NEHA, role, where);
  await enforce();
  return opsAs(person(NEHA));
};
interface Body {
  readonly kinds?: object[];
  readonly week?: string;
  readonly this_week?: string;
  readonly figures?: object | null;
  readonly weeks?: { readonly answered: number }[];
}
const get = async (app: App, path: string) => {
  const response = await request(app, `/api${path}`);
  return { status: response.status, body: await response.json<Body>() };
};
const send = async (app: App, act: string, body: object) => {
  const response = await post(app, `/api/calls/${id}/${act}`, body);
  const answered = await response.text();
  const { error } = JSON.parse(answered === "" ? "{}" : answered) as { error?: { code: string; fields?: string[] } };
  return { status: response.status, said: [error?.code, ...(error?.fields ?? [])], answered };
};
const AGREED = { over: 0, verdict: { what: "agreed" } };
const kept = () => env.DB.prepare("SELECT name, part FROM call_callers WHERE kept_by <> 'ready'").all();

beforeEach(async () => {
  const ringing = await aCallOfAKind(SHAPE);
  await ringing.minute(1);
  ringing.ends({ scored: SCORED, costCents: 4 });
  await ringing.minute(10);
  // In the week before the one the routes' clock is in.
  await run("UPDATE calls SET placed_at = '2026-09-16T06:00:00.000Z', first_placed_at = '2026-09-16T06:00:00.000Z'");
  id = (await env.DB.prepare("SELECT id FROM calls").first<string>("id")) ?? "";
});

describe("whose calls a caller has", () => {
  it.each([
    ["care_agent", 1, true],
    ["care_manager", 1, true],
    ["admin", 1, true],
    ["viewer", 1, false],
    // They see Care's clients, and no call of Care's kinds.
    ["growth", 0, null],
  ] as const)("is by their team, as %s", async (role, waiting, mine) => {
    const app = await holding(role);
    expect((await get(app, "/calls")).body).toMatchObject({ waiting });
    const one = await get(app, `/calls/${id}`);
    expect(one.status).toBe(waiting === 0 ? 404 : 200);
    if (mine !== null) expect(one.body).toMatchObject({ call: { mine, score: 50 } });
    const week = await get(app, "/call-weeks?week=2026-09-16");
    expect(week.body.kinds).toHaveLength(waiting);
    expect((await get(app, `/call-weeks/${KIND}?week=2026-09-16`)).status).toBe(waiting === 0 ? 404 : 200);
  });

  it("is Growth's once the kind is, and no longer Care's", async () => {
    await run("UPDATE call_kinds SET team = 'growth' WHERE id = ?1", KIND);
    const growth = await holding("growth");
    expect((await get(growth, `/calls/${id}`)).body).toMatchObject({ call: { mine: true } });
    await run("DELETE FROM staff_roles");
    await holdRole(NEHA, "care_manager");
    expect((await get(growth, `/calls/${id}`)).status).toBe(404);
  });

  it("is held to the cities their role is given in", async () => {
    const elsewhere = await holding("care_agent", "city:Nowhere");
    expect((await get(elsewhere, "/calls")).body).toEqual({ waiting: 0, more: false, calls: [] });
    expect((await get(elsewhere, `/calls/${id}`)).status).toBe(404);
    expect((await send(elsewhere, "review", AGREED)).status).toBe(404);
    expect((await send(elsewhere, "note", { note: "Good." })).status).toBe(404);
    expect((await send(elsewhere, "keep-caller", CALLER)).status).toBe(404);
    expect((await get(elsewhere, "/call-weeks?week=2026-09-16")).body).toMatchObject({ kinds: [] });
    const { status, body } = await get(elsewhere, `/call-weeks/${KIND}?week=2026-09-16`);
    expect([status, body.figures, body.weeks?.map(({ answered }) => answered)]).toEqual([
      ...[200, null, body.weeks?.map(() => 0)],
    ]);
  });

  it("is refused to a role of neither team", async () => {
    const app = await holding("supply_chain");
    for (const path of ["/calls", `/calls/${id}`, "/call-weeks", `/call-weeks/${KIND}`]) {
      expect((await get(app, path)).status).toBe(403);
    }
  });

  it("may be read and not reviewed by who may only look", async () => {
    const app = await holding("viewer");
    for (const [act, body] of [
      ["review", AGREED],
      ["note", { note: "Good." }],
      ["keep-caller", CALLER],
    ] as const) {
      expect((await send(app, act, body)).status).toBe(403);
    }
  });
});

describe("a review", () => {
  it("stands on the call read after it, and one made over an older one is refused", async () => {
    const app = await holding("care_agent");
    const verdict = { what: "line", line: "asked", answer: "yes", said: "" };
    expect((await send(app, "review", { over: 0, verdict })).status).toBe(204);
    expect((await get(app, `/calls/${id}`)).body).toMatchObject({ call: { score: 100, reviews: 1 } });
    expect(await send(app, "review", { over: 0, verdict: { ...verdict, answer: "partly" } })).toMatchObject({
      status: 409,
      said: ["superseded"],
    });
    expect((await get(app, "/calls?tab=reviewed")).body).toMatchObject({ waiting: 0, calls: [{ id }] });
  });

  it("refuses a line and a rule the call was not scored by, and one that changes nothing", async () => {
    const app = await holding("care_agent");
    for (const verdict of [
      { what: "line", line: "gone", answer: "yes" },
      { what: "rules", broken: [1] },
      { what: "line", line: "asked", answer: "no", said: "It let the day go." },
      { what: "rules", broken: [] },
    ]) {
      expect(await send(app, "review", { over: 0, verdict })).toMatchObject({
        status: 400,
        said: ["invalid_request", "verdict"],
      });
    }
  });

  it("that is a note is on the call, and an empty one is refused", async () => {
    const app = await holding("care_agent");
    expect((await send(app, "note", { note: " " })).status).toBe(400);
    expect((await send(app, "note", { note: "Good." })).status).toBe(204);
    expect((await get(app, `/calls/${id}`)).body).toMatchObject({ call: { notes: [{ note: "Good.", by: NEHA }] } });
    const entries = env.DB.prepare(
      "SELECT action, subject_id FROM audit_log WHERE action IN ('call.note', 'call.review')",
    );
    expect((await entries.all()).results).toEqual([{ action: "call.note", subject_id: id }]);
  });
});

it.each([
  ["review", AGREED],
  ["note", { note: "Good." }],
  ["keep-caller", CALLER],
] as const)("answers a %s with nothing, so no copy of the call is kept with the answer", async (act, body) => {
  const app = await holding("care_agent");
  expect(await send(app, act, body)).toMatchObject({ status: 204, answered: "" });
});

describe("a caller kept from a call", () => {
  it("is its kind's, once however often it is sent, and outlives the call", async () => {
    const app = await holding("care_agent");
    expect((await send(app, "keep-caller", CALLER)).status).toBe(204);
    expect((await send(app, "keep-caller", CALLER)).status).toBe(204);
    expect((await get(app, "/calls")).body).toMatchObject({ waiting: 1 });
    await run("DELETE FROM calls");
    expect((await kept()).results).toEqual([{ name: CALLER.name, part: CALLER.part }]);
    const entries = env.DB.prepare("SELECT subject_kind, subject_id FROM audit_log WHERE action = 'call.keep_caller'");
    expect((await entries.all()).results).toEqual([{ subject_kind: "call_kind", subject_id: KIND }]);
  });

  it("is refused under a name the kind has, however it is typed", async () => {
    const app = await holding("care_agent");
    await send(app, "keep-caller", CALLER);
    const other = { ...CALLER, name: "has to ask at  Home", part: "You are busy." };
    expect(await send(app, "keep-caller", other)).toMatchObject({ status: 409, said: ["name_taken"] });
  });

  it("says nothing of the person: no name, number or place", async () => {
    const app = await holding("care_agent");
    const name = await env.DB.prepare("SELECT name FROM people WHERE id = ?1").bind(PERSON).first<string>("name");
    const city = await env.DB.prepare("SELECT name FROM cities LIMIT 1").first<string>("name");
    for (const [part, why] of [
      [`Say you are ${name?.split(" ")[0]?.toUpperCase() ?? ""}.`, "person"],
      ["Say 98100 00062.", "number"],
      [`You live in ${city ?? ""}.`, "place"],
    ]) {
      const { said } = await send(app, "keep-caller", { ...CALLER, part });
      expect(said).toEqual(["invalid_request", `part.${why ?? ""}`]);
    }
    expect((await kept()).results).toEqual([]);
  });

  it.each<[string, string, string]>([
    ["the city staff set", "UPDATE people SET said_city = 'Jaipur', created_at = ?2 WHERE id = ?1", "जयपुर"],
    [
      "the city they wait for",
      "INSERT INTO waitlist_entries (id, person_id, contact_consent_at, created_at, city) VALUES ('w', ?1, ?2, ?2, 'Jaipur')",
      "जयपुर",
    ],
    [
      "the area of a pincode of ours",
      "UPDATE people SET pincode = '302001', created_at = ?2 WHERE id = ?1",
      "Moti Bagh",
    ],
    ["the district of a pincode", "UPDATE people SET pincode = '302099', created_at = ?2 WHERE id = ?1", "Tonk"],
    [
      "the post office of a pincode",
      "UPDATE people SET pincode = '302099', created_at = ?2 WHERE id = ?1",
      "Lal Kothi",
    ],
  ])("says nothing of %s, with no address", async (_what, sql, said) => {
    const app = await holding("care_agent");
    await run(
      "INSERT INTO serviceable_pincodes (pincode, area, city) SELECT '302001', 'Moti Bagh', name FROM cities LIMIT 1",
    );
    await run(
      `INSERT INTO pincode_directory (pincode, district, state, office_names, refreshed_on)
       VALUES ('302099', 'TONK', 'RAJASTHAN', 'Lal Kothi S.O;Civil Lines HO', '2026-10-01')`,
    );
    const part = `You are near ${said}.`;
    expect((await send(app, "keep-caller", { ...CALLER, part })).status).toBe(204);
    await run("DELETE FROM call_callers");
    await run(sql, PERSON, "2026-10-01T06:00:00.000Z");
    expect((await send(app, "keep-caller", { ...CALLER, part })).said).toEqual(["invalid_request", "part.place"]);
  });

  it.each(["line1", "line2", "building", "tower", "landmark"] as const)("says nothing of their %s", async (part) => {
    const app = await holding("care_agent");
    await anAddress(PERSON, { [part]: "Tower 9, near Neem Arcade" });
    for (const words of ["You live in Tower 9.", "You are by the shop at Neem Arcade."]) {
      expect((await send(app, "keep-caller", { ...CALLER, part: words })).said).toEqual([
        "invalid_request",
        "part.place",
      ]);
    }
  });
});

describe("a week asked for", () => {
  it("is the one before this where none is, and never one to come", async () => {
    const app = await holding("care_agent");
    const { body } = await get(app, "/call-weeks");
    const { body: ahead } = await get(app, "/call-weeks?week=2099-01-01");
    expect(new Date(body.this_week ?? "").getTime() - new Date(body.week ?? "").getTime()).toBe(7 * 86_400_000);
    expect(ahead.week).toBe(body.this_week);
    expect((await get(app, "/call-weeks?week=soon")).status).toBe(400);
  });
});
