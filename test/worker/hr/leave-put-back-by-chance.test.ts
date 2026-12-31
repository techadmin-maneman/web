// Leave taken back and put back in any order, seeded runs (src/domain/hr/leave-push.ts, leave-pull.ts): console acts, the
// five-minute pass, a cancel made by a person in Frappe and Frappe's own news, some of them while a push waits for
// Frappe's answer, and answers lost before or after the call was carried out. Once all of it has been heard, leave that
// stands in the console stands in Frappe once and leave that does not stands there no more. A failure names its seed.
// One order is left out, as nothing here can end it: an application Frappe made and never answered for has no link, so
// leave taken back before the next pass finds it cancels nothing there.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { addLeave, deleteLeave, restoreLeave as restoreCare } from "../../../src/domain/care/cover.ts";
import { cancelLeave, recordLeave, restoreLeave } from "../../../src/domain/dispatch/leave.ts";
import { applyFrappeLeave } from "../../../src/domain/hr/leave-pull.ts";
import { pushLeave, pushPending } from "../../../src/domain/hr/leave-push.ts";
import { WORKING_HOURS } from "../../../src/policy/start-times.ts";
import { HrRefused } from "../../../src/providers/hr/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { aTechnician } from "../fixtures/index.ts";
import { anEmployee, fakeHr, type FakeHr } from "./fake-hr.ts";

const SEEDS = 60;
const STEPS = 4;
const IMRAN = "44444444-4444-4444-8444-444444444441";
const NEHA = "neha@example.com";
const STAFF = { kind: "staff", id: "ops@example.com" } as const;
const DAYS = { from: "2026-09-24", to: "2026-09-25" };
const audit = { surface: "ops", actor: STAFF, action: "technician.leave", requestId: null } as const;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

let hr: FakeHr;
let seconds: number;
const tick = () => new Date(NOW.getTime() + (seconds += 1) * 1000);
const context = () => ({
  ...{ db: env.DB, hr, environment: "staging" as const, now: tick() },
  ...{ hours: WORKING_HOURS, halfDayMinutes: 240 },
});
const change = () => ({ actor: STAFF, now: tick(), requestId: "r" });

const SIDES = {
  technician: {
    record: async () => {
      const leave = { technicianId: IMRAN, ...DAYS, fromTime: null, toTime: null, note: null, actor: STAFF.id };
      const recorded = await recordLeave({
        ...{ db: env.DB, leave: { ...leave, leaveType: "casual" as const } },
        ...{ today: "2026-09-21", now: tick(), audit },
      });
      if (recorded.kind !== "recorded") throw new Error(recorded.kind);
      return recorded.id;
    },
    takeBack: (id: string): Promise<unknown> =>
      cancelLeave(env.DB, { technicianId: IMRAN, leaveId: id, actor: STAFF.id, audit }, tick()),
    putBack: (id: string): Promise<string> => restoreLeave(env.DB, { technicianId: IMRAN, leaveId: id, audit }, tick()),
    standing: "SELECT hr_synced_at FROM technician_leave WHERE id = ?1 AND cancelled_at IS NULL",
  },
  care: {
    record: () => addLeave(env.DB, { ...change(), email: NEHA, ...DAYS, leaveType: "casual" }),
    takeBack: (id: string): Promise<unknown> => deleteLeave(env.DB, { ...change(), id }),
    putBack: (id: string): Promise<string> =>
      restoreCare(env.DB, { ...change(), id, email: NEHA, ...DAYS, leave_type: "casual" }),
    standing: "SELECT hr_synced_at FROM care_leave WHERE id = ?1",
  },
} as const;

/** How often leave was put back while Frappe was cancelling it, and taken back while it was being sent there. */
const reached = { "back in a cancel": 0, "off in a send": 0 };

beforeEach(async () => {
  await markDatabase();
  seconds = 0;
  hr = fakeHr();
  hr.employees.set("HR-EMP-00002", anEmployee({ technicianId: IMRAN }));
  hr.employees.set("HR-EMP-00007", anEmployee({ id: "HR-EMP-00007", role: "care", email: NEHA }));
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'test', ?2)").bind(
      NEHA,
      NOW.toISOString(),
    ),
    env.DB.prepare(
      `INSERT INTO staff_roles (email, role, geography, place, given_by, given_at)
       VALUES (?1, 'care_agent', 'national', NULL, 'test', ?2)`,
    ).bind(NEHA, NOW.toISOString()),
  ]);
  await aTechnician({ id: IMRAN, zone: "Gurgaon", mobile_e164: "+919810000009", hr_employee: "HR-EMP-00002" });
});

const RUNS = (["technician", "care"] as const).flatMap((kind) =>
  Array.from({ length: SEEDS }, (_, seed) => ({ kind, seed: seed + 1 })),
);

it.each(RUNS)("$kind leave ends in Frappe as it stands here, seed $seed", async ({ kind, seed }) => {
  const side = SIDES[kind];
  const next = numbers(seed);
  const chance = (of: number) => next() < of;
  const did: string[] = [];
  const id = await side.record();
  const row = () => env.DB.prepare(side.standing).bind(id).first<{ hr_synced_at: string | null }>();
  let wanted = true;
  const cancelled = { byHand: false };
  /** Cancelled applications whose news has not come since. */
  const untold = new Set<string>();
  let settling = false;
  let asking: "cancelLeave" | "submitLeave" | "leaveOn" | null = null;
  /** Whether Frappe holds an application of ours with no link to it. */
  const isAdrift = async () => {
    const { results } = await env.DB.prepare("SELECT application FROM hr_leave_links").all<{ application: string }>();
    const linked = new Set(results.map((each) => each.application));
    return [...hr.applications.values()].some((each) => !each.cancelled && !linked.has(each.id));
  };

  const news = async (application: string) => {
    const held = hr.applications.get(application);
    if (held === undefined) return;
    did.push(`news ${application}${held.cancelled ? " cancelled" : ""}`);
    if (held.cancelled) untold.delete(application);
    await applyFrappeLeave(context(), held);
  };
  /** One thing that happens in the console or in Frappe; a push of its own only where `deep` allows. */
  const act = async (deep: number, roll = next()): Promise<void> => {
    const applications = [...hr.applications.values()];
    if (roll < 0.55) {
      const stands = (await row()) !== null;
      if (stands && (await isAdrift())) return;
      if (!stands && asking === "cancelLeave") reached["back in a cancel"] += 1;
      if (stands && asking !== null && asking !== "cancelLeave") reached["off in a send"] += 1;
      did.push(stands ? "take back" : "put back");
      wanted = !stands;
      if (stands) await side.takeBack(id);
      else expect(await side.putBack(id)).toBe("restored");
      if (deep > 0 && chance(0.7)) await push(deep - 1);
    } else if (roll < 0.7) {
      const errored = chance(0.4);
      did.push(errored ? "hourly pass" : "pass");
      if (deep > 0) await pushPending(context(), { errored });
    } else if (roll < 0.95) {
      const [told] = [...untold, ...applications.map((each) => each.id)].slice(Math.floor(next() * 2));
      if (told !== undefined) await news(told);
    } else {
      const held = applications.find((each) => !each.cancelled);
      if (held === undefined) return;
      did.push(`cancelled by hand ${held.id}`);
      cancelled.byHand = true;
      hr.applications.set(held.id, { ...held, cancelled: true, cancelledByUs: false });
      untold.add(held.id);
    }
  };
  /** What happens while Frappe is asked: other acts, and the answer lost before the call was carried out or after. */
  const meanwhile = (method: "cancelLeave" | "submitLeave" | "leaveOn", deep: number) => {
    const [acts, lost] = [1 + Math.floor(next() * 2), next()];
    hr.during(method, async () => {
      if (settling) return;
      const args = hr.calls.at(-1)?.args ?? [];
      asking = method;
      did.push(`(while ${method}:`);
      // The leave taken back or put back first, more often than not: that is what crosses.
      for (let done = 0; done < acts; done += 1) await act(deep, done === 0 && chance(0.7) ? 0 : next());
      did.push("so far)");
      asking = null;
      if (lost > 0.4 || (method === "submitLeave" && (await row()) === null)) return;
      did.push(`${method} lost ${lost < 0.2 ? "after" : "before"}`);
      if (lost < 0.2) await (hr[method] as (...given: readonly unknown[]) => Promise<unknown>)(...args);
      hr.failNext(method, new HrRefused("unavailable", "no answer"));
    });
  };
  const push = async (deep: number): Promise<void> => {
    if (deep > 0)
      for (const method of ["cancelLeave", "submitLeave", "leaveOn"] as const)
        if (chance(0.6)) meanwhile(method, deep - 1);
    did.push("push");
    const before = new Set([...hr.applications.values()].filter((each) => each.cancelled).map((each) => each.id));
    await pushLeave(context(), kind, id);
    for (const each of hr.applications.values()) if (each.cancelled && !before.has(each.id)) untold.add(each.id);
  };

  await push(0);
  // Short runs too: in a long one, what comes later puts right what went wrong before it.
  const steps = 1 + Math.floor(next() * STEPS);
  for (let step = 0; step < steps; step += 1) await act(3);

  settling = true;
  // A lost answer still set for a call never made is let go: Frappe answers from here on.
  hr.failNext("leaveOn", null);
  for (let round = 0; round < 3; round += 1) {
    // News of a cancel of our own may never come: every other run ends without it. A person's is all we have of theirs.
    for (const each of [...hr.applications.values()]) {
      if (each.cancelled && (seed % 2 === 0 || !each.cancelledByUs)) await news(each.id);
    }
    await pushPending(context(), { errored: true });
  }

  const now = await row();
  const standing = [...hr.applications.values()].filter((each) => !each.cancelled);
  const { results: links } = await env.DB.prepare("SELECT application, cancel_queued_at FROM hr_leave_links").all<{
    application: string;
    cancel_queued_at: string | null;
  }>();
  const gone = new Set([...hr.applications.values()].filter((each) => each.cancelled).map((each) => each.id));
  expect(
    {
      frappe: standing.map((each) => `${each.from}..${each.to}`),
      // A link left to an application cancelled there does nothing: cancelling it again changes nothing.
      links: links.map((each) => each.application).filter((each) => !gone.has(each)),
      waits: now?.hr_synced_at === null || links.some((each) => each.cancel_queued_at !== null),
      ...(cancelled.byHand ? {} : { stands: now !== null }),
    },
    did.join(", "),
  ).toEqual({
    frappe: now === null ? [] : [`${DAYS.from}..${DAYS.to}`],
    links: standing.map((each) => each.id),
    waits: false,
    ...(cancelled.byHand ? {} : { stands: wanted }),
  });
});

it("crossed Frappe both ways, many times", () => {
  expect(Math.min(...Object.values(reached)), JSON.stringify(reached)).toBeGreaterThan(10);
});
