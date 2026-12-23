// What a client is sent by a flow whose waits ops added to or changed (src/domain/flows/served.ts): each message goes on
// the day the page says, once, whichever wait it follows. NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import { moveAll } from "../../../src/domain/flows/moving.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createLogger } from "../../../src/log.ts";
import type { FlowDefinition, FlowStep } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { captureLogs } from "../helpers.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, minute, passOf } from "./timed-pass.ts";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const evening = (days: number) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * 24 * 3_600_000);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: CLIENT });
  await aConsent(CLIENT);
  await aConsent(CLIENT, {
    purpose: "whatsapp_launches",
    notice_version: "whatsapp-launches-v1",
    granted: 1,
    created_at: "2026-09-01T06:30:00.000Z",
  });
});

const aDemo = () =>
  aVisit({
    person_id: CLIENT,
    type: "consultation",
    status: "completed",
    window_start: "2026-09-21T06:30:00.000Z",
    technician_id: "t1",
  });

/** What the client was sent, and how many days on, over a pass and a minute each evening `from` one on. */
async function sentBy(days: number, from = 0): Promise<string[]> {
  const sent: string[] = [];
  for (let day = from; day <= days; day += 1) {
    await passOf([AFTER_DEMO, FIT_NUDGES], evening(day), { held: { awaiting: new Set(), reviewLink: null } });
    await minute(evening(day));
    const { results } = await env.DB.prepare("SELECT kind FROM outbound_messages WHERE created_at = ?1")
      .bind(evening(day).toISOString())
      .all<{ kind: string }>();
    sent.push(...results.map(({ kind }) => `${String(day)} ${kind}`));
  }
  return sent;
}

const steps =
  (change: (step: FlowStep) => FlowStep, more: readonly FlowStep[] = []) =>
  (flow: FlowDefinition) => ({
    ...flow,
    steps: [...flow.steps.map(change), ...more],
  });

it("sends what follows a wait they added", async () => {
  const added = { id: "added", kind: "wait", until: { after: "visit", by: { days: 5 } }, next: "nudge" } as const;
  await opsPublish(
    "after",
    steps((step) => (step.id === "going_ahead" ? { ...step, otherwise: "added" } : step) as FlowStep, [added]),
  );
  await aDemo();
  expect(await sentBy(9)).toEqual(["0 consultation_follow_up", "5 fit_nudge", "7 fit_last_nudge"]);
});

type Until = Extract<FlowStep, { kind: "wait" }>["until"];
/** Gives the waits whose ID begins so another time. */
const retimed = (times: Readonly<Record<string, Until>>) =>
  opsPublish(
    "after",
    steps((step) => {
      const until = Object.entries(times).find(([id]) => step.id.startsWith(id))?.[1];
      return step.kind === "wait" && until !== undefined ? { ...step, until } : step;
    }),
  );

it("sends what follows a wait made longer than the flow kept its runs", async () => {
  await retimed({ week: { after: "visit", by: { days: 12 } }, day_: { after: "visit", by: { days: 13 } } });
  await aDemo();
  expect(await sentBy(14)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "12 fit_last_nudge"]);
});

it("keeps a run for a wait that counts from a message", async () => {
  const until = { after: { step: "nudge" }, by: { days: 9 } } as const;
  await opsPublish(
    "after",
    steps((step) => (step.id === "week" && step.kind === "wait" ? { ...step, until } : step)),
  );
  await aDemo();
  expect(await sentBy(13)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "11 fit_last_nudge"]);
});

it.each([
  ["off", { off: true }, 0],
  ["too late to go", {}, 1],
] as const)("counts from when a message was gone past that was %s", async (_, change, from) => {
  const until = { after: { step: "nudge" }, by: { days: 4 } } as const;
  await opsPublish(
    "after",
    steps((step) => {
      if (step.id === "nudge" && step.kind === "message") return { ...step, ...change };
      return step.id === "week" && step.kind === "wait" ? { ...step, until } : step;
    }),
  );
  await aDemo();
  // Entered in time, and then nothing until the day's look: on the nudge's own day, or the day after it.
  await sentBy(0);
  await moveAll({ db: env.DB, now: evening(2 + from), log: createLogger() }, FIGURES);
  expect(await sentBy(9, 2 + from)).toEqual([`${String(6 + from)} fit_last_nudge`]);
});

it("reminds of a visit booked before a longer wait was published as was said then, and of one booked after by the new", async () => {
  const booked = (window_start: string, first_seen_at: string) =>
    aVisit({
      person_id: CLIENT,
      type: "service",
      status: "scheduled",
      window_start,
      first_seen_at,
      technician_id: "t1",
    });
  // Two days off as the wait becomes three days: by the new version its reminder's day has gone.
  await booked("2026-09-23T06:30:00.000Z", "2026-09-20T06:30:00.000Z");
  await opsPublish(
    "day",
    steps((step) =>
      step.id === "evening_before" && step.kind === "wait"
        ? { ...step, until: { before: "visit", by: { days: 3 } } }
        : step,
    ),
  );
  await booked("2026-09-26T06:30:00.000Z", evening(0).toISOString());
  const sent: number[] = [];
  for (const day of [0, 1, 2, 3, 4]) sent.push((await passOf([EVENING_BEFORE], evening(day))).length);
  expect(sent).toEqual([0, 1, 1, 0, 0]);
});

it("sends what follows a wait that counts from a message, by when that went", async () => {
  const until = { after: { step: "nudge" }, by: { days: 4 } } as const;
  const added = { id: "added", kind: "wait", until, next: "still_going_ahead" } as const;
  await opsPublish("after", (flow) => ({
    ...flow,
    steps: flow.steps.flatMap((step): FlowStep[] => {
      if (step.id === "week") return [added];
      return [step.id === "nudge" && step.kind === "message" ? { ...step, next: "added" } : step];
    }),
  }));
  await aDemo();
  expect(await sentBy(9)).toEqual(["0 consultation_follow_up", "2 fit_nudge", "6 fit_last_nudge"]);
});
