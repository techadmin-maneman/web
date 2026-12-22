// Someone at each place in the flow after a demo (docs/decisions/0440-flows-move-by-events.md) who is merged, changes
// number, says STOP or is erased as they or staff do it: a merge and a new number leave them where they were, with what
// is still to come going once, and after a STOP or an erasure nothing does. The demo was on Saturday 19 September 2026.
// Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { stopByReply } from "../../../src/domain/messages/stop-messages.ts";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase } from "../basics.ts";
import { eraseByMobile } from "../erasing.ts";
import { askToChange, confirmChange, KEPT, merge, MERGED, rows, SECOND, twoRecords } from "../merging/merged.ts";
import { minute, passOf } from "./timed-pass.ts";

/** 6 pm in India so many days after the demo, and so many seconds after that. */
const evening = (days: number, seconds = 0) =>
  new Date(Date.parse("2026-09-19T12:30:00Z") + days * 86_400_000 + seconds * 1000);
const nudges = (now: Date) => passOf([AFTER_DEMO, FIT_NUDGES], now);

const agrees = (person = MERGED, at = evening(-1)) =>
  aConsent(person, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted: 1,
    created_at: at.toISOString(),
  });
const booksAFit = (person = MERGED) =>
  aVisit({
    person_id: person,
    technician_id: "t1",
    type: "first_fit",
    status: "scheduled",
    window_start: "2026-10-05T04:30:00.000Z",
  });
const wearsTheirOwn = () =>
  env.DB.prepare("INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('own', ?1, 'mono', ?2)")
    .bind(MERGED, evening(0).toISOString())
    .run();
const isLost = () =>
  env.DB.prepare(
    `INSERT INTO visit_outcomes (id, appointment_id, outcome, lost_reason, updated_at) VALUES ('o', 'demo', 'done', 'price', ?1)`,
  )
    .bind(evening(0).toISOString())
    .run();

/** Each place: the evening they come to it, what brings them there, and the nudges still to come from it. */
const PLACES = [
  { step: "two_days", day: 0, brought: () => agrees(), toCome: ["fit_nudge", "fit_last_nudge"] },
  { step: "week", day: 2, brought: () => agrees(), toCome: ["fit_last_nudge"] },
  { step: "week_booked", day: 2, brought: () => Promise.all([agrees(), booksAFit()]), toCome: [] },
  { step: "week_own", day: 2, brought: () => Promise.all([agrees(), wearsTheirOwn()]), toCome: [] },
  { step: "week_none", day: 2, brought: () => Promise.resolve(), toCome: [] },
  { step: "lost_wait", day: 2, brought: () => Promise.all([agrees(), isLost()]), toCome: [] },
] as const;

const runs = () => rows("SELECT person_id, step FROM flow_runs WHERE ended_at IS NULL");
const messages = async () =>
  (await rows("SELECT kind, person_id FROM outbound_messages WHERE kind LIKE 'fit%' ORDER BY created_at")) as {
    kind: string;
    person_id: string;
  }[];
/** Every evening left of the flow, each looked at twice. */
async function theRest(): Promise<void> {
  for (const day of [2, 3, 7, 8]) {
    await nudges(evening(day, 600));
    await nudges(evening(day, 1200));
  }
}

async function broughtTo({ step, day, brought }: (typeof PLACES)[number]): Promise<void> {
  await brought();
  for (const each of day === 0 ? [0] : [0, day]) await nudges(evening(each));
  await minute(evening(day, 60));
  expect(await runs()).toEqual([{ person_id: MERGED, step }]);
}

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await twoRecords();
  await aConsent(MERGED, { created_at: evening(-1).toISOString() });
  await aVisit({
    id: "demo",
    person_id: MERGED,
    technician_id: "t1",
    type: "consultation",
    status: "completed",
    window_start: "2026-09-19T04:30:00.000Z",
  });
});

describe.each(PLACES)("someone at $step", (place) => {
  const { step, day, toCome } = place;
  const acts = evening(day, 3600);
  const after = evening(day, 3660);
  beforeEach(() => broughtTo(place));

  it("stays there through a merge, with the rest once, on the record kept", async () => {
    const before = await messages();
    expect(await merge(KEPT, MERGED, acts)).toBe("merged");
    await minute(after);
    expect(await runs()).toEqual([{ person_id: KEPT, step }]);
    await theRest();
    const all = await messages();
    expect(all.slice(before.length).map(({ kind }) => kind)).toEqual(toCome);
    expect(all.every(({ person_id }) => person_id === KEPT)).toBe(true);
  });

  it("stays there through a change of number, with the rest once", async () => {
    const before = await messages();
    await askToChange("change", MERGED, "+919876533333", acts);
    expect(await confirmChange("change", acts)).toEqual({ personId: MERGED });
    await minute(after);
    expect(await runs()).toEqual([{ person_id: MERGED, step }]);
    await theRest();
    expect((await messages()).slice(before.length).map(({ kind }) => kind)).toEqual(toCome);
  });

  it("is sent nothing more after a STOP", async () => {
    const before = await messages();
    await stopByReply(env.DB, { mobileE164: SECOND, requestId: "stop", now: acts }, () => Promise.resolve([]));
    await minute(after);
    await theRest();
    expect(await messages()).toEqual(before);
  });

  it("leaves no run, and nothing told of them, once erased, and is not entered again", async () => {
    await booksAFit();
    expect(await rows("SELECT 1 FROM flow_events WHERE looked_at IS NULL")).not.toEqual([]);
    expect(await eraseByMobile(SECOND, acts)).not.toBeNull();
    const left = "SELECT person_id FROM flow_runs UNION ALL SELECT person_id FROM flow_events";
    expect(await rows(left)).toEqual([]);
    expect(await minute(after)).toBe(0);
    const before = await messages();
    await theRest();
    expect(await messages()).toEqual(before);
    expect(await rows(left)).toEqual([]);
  });
});

describe("a merge in the middle of a flow", () => {
  const notAgreed = PLACES[4];

  it("loses nothing told of the record let go and not looked at yet", async () => {
    await broughtTo(notAgreed);
    await agrees(MERGED, evening(2, 1800));
    await merge(KEPT, MERGED, evening(2, 3600));
    await minute(evening(2, 3660));
    expect(await runs()).toEqual([{ person_id: KEPT, step: "nudge" }]);
  });

  it("moves them within the minute by what the record kept already had", async () => {
    await broughtTo(notAgreed);
    await agrees(KEPT);
    await merge(KEPT, MERGED, evening(2, 3600));
    await minute(evening(2, 3660));
    expect(await runs()).toEqual([{ person_id: KEPT, step: "nudge" }]);
  });
});
