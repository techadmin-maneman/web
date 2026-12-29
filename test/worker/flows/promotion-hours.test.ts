// A flow's promotional message already written, sent by the hours ops set (src/domain/flows/promotion-hours.ts): a retry
// at night waits for the morning, and the sweeper sends it then. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { answerOf } from "../../../src/domain/flows/promotion-hours.ts";
import { messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { joinPacedLine } from "../../../src/domain/messages/paced-line.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { PACED_GAP_SECONDS } from "../../../src/policy/message-pacing.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { requeueUnsentMessages } from "../../../src/scheduled/unsent-messages.ts";
import { captureLogs, fakeDependencies, fakeQueue, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { aConsent, aLead } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { log, message } from "../messages/messaging-fixtures.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const AT_NIGHT = new Date("2026-09-21T17:00:00.000Z"); // 10.30 pm in India
const OPENS = new Date("2026-09-22T03:30:00.000Z"); // 9 am the next day
const after = (from: Date, minutes: number) => new Date(from.getTime() + minutes * 60_000);

async function written(kind: string, at: Date): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('m1', ?1, 'p', ?2, 'person', 'p', 'queued', ?1)`,
  )
    .bind(at.toISOString(), kind)
    .run();
}
const send = (now: Date) =>
  sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps: fakeDependencies({ now: () => now }), log, messageId: "m1" });
async function swept(now: Date): Promise<string[]> {
  const deps = fakeDependencies({ now: () => now });
  const run = { db: env.DB, queue: fakeQueue(), deps, log: createLogger(), now, budget: createCallBudget(50) };
  return requeueUnsentMessages(run);
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await insertPerson("p", "+919810000001", "Arjun Mehta");
  await aConsent("p", { purpose: "whatsapp_launches" });
  await aConsent("p", { purpose: "whatsapp_visits" });
  await aLead("p", {});
});

it.each(["own_patch_welcome", "own_patch_nudge"])("keeps %s until the hours open, then sends it", async (kind) => {
  await written(kind, after(AT_NIGHT, -100));
  await send(AT_NIGHT);
  expect(await message()).toMatchObject({ state: "queued", attempts: 0 });
  const due = env.DB.prepare("SELECT due_at FROM outbound_messages WHERE id = 'm1'");
  expect(await due.first("due_at")).toBe(OPENS.toISOString());
  // The night through, and past the hour it would have been a day old at.
  expect(await swept(after(AT_NIGHT, 60))).toEqual([]);
  expect(await swept(after(OPENS, -1))).toEqual([]);
  expect(await swept(after(OPENS, 6))).toEqual(["m1"]);
  await send(after(OPENS, 7));
  expect(await message()).not.toMatchObject({ state: "queued" });
});

it("gives it its day to be sent in from when the hours opened", async () => {
  await written("own_patch_nudge", after(AT_NIGHT, -100));
  await send(AT_NIGHT);
  await swept(after(AT_NIGHT, 24 * 60));
  expect(await message()).toMatchObject({ state: "queued" });
});

it("holds up none of the messages paced that night, which queue behind one another alone", async () => {
  await written("own_patch_welcome", after(AT_NIGHT, -1));
  await send(AT_NIGHT);
  const [first] = await joinPacedLine(env.DB, after(AT_NIGHT, 5), [{ id: "launch" }]);
  expect(first?.delaySeconds).toBe(0);
  const waiting = { person_id: "p", kind: "area_launch", subject_kind: "waitlist_entry", subject_id: "w" } as const;
  const paced = { created_at: AT_NIGHT.toISOString(), queued_at: AT_NIGHT.toISOString() };
  const due = { state: "queued", due_at: after(AT_NIGHT, 10).toISOString() } as const;
  await writeRow("outbound_messages", { id: "m2", ...waiting, ...paced, ...due }, {});
  const [next] = await joinPacedLine(env.DB, after(AT_NIGHT, 5), [{ id: "launch" }]);
  expect(next?.delaySeconds).toBe(5 * 60 + PACED_GAP_SECONDS);
});

it("sends one about their visits whatever the hour", async () => {
  await written("own_patch_care", after(AT_NIGHT, -1));
  await send(AT_NIGHT);
  expect(await message()).not.toMatchObject({ state: "queued" });
});

it.each([
  ["a reminder is due behind it", "visit_reminder_v1", "let_go"],
  ["another that waits is due behind it", "second_check_in_v3", "held"],
] as const)("a check-in a call holds is held, and let go only where %s: %s", async (_what, template, answer) => {
  const say = (id: string, said: string) =>
    ({ id, kind: "message", template: said, goes: "any_time", late: "any", next: "end" }) as const;
  const [check, behind] = [say("check", "first_check_in_v1"), say("behind", template)];
  const agreed = {
    hearsOfVisits: true,
    saidNoToVisits: false,
    agreedToLaunches: true,
    hourCame: true,
    hourTooLate: false,
  };
  const reach = {
    ...agreed,
    erased: false,
    hasNumber: true,
    askedNot: false,
    mayBeCalled: true,
    stoppedOnCall: false,
    heldByCall: true,
    visitAhead: false,
  };
  const pass = {
    db: env.DB,
    now: OPENS,
    log,
    hours: 18,
    promotionTimes: PROMOTION_TIMES,
    kinds: { message: messageStep(env.DB) },
  };
  const due = (letGo: ReadonlyMap<string, string>) =>
    [check, behind].filter(({ id }) => !letGo.has(id)).map((step) => ({ step, came: null }));
  const none = { moments: {}, since: null, facts: new Set<never>(), waiting: new Set<string>() };
  const now = { event: "number_left", ...none, done: new Map(), answers: new Map() } as const;
  const behindIt = { without: due, version: { leaves: [], steps: [check, behind] } };
  const flow = { ...pass, valueOf: () => null };
  expect(await answerOf({ step: check, came: null }, { reach, now }, flow, behindIt)).toBe(answer);
});
