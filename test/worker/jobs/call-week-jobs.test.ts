// Monday's line on each kind of AI call (src/scheduled/call-week-jobs.ts). Everyone and everything in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { alertDepartment, alertKind } from "../../../src/policy/alerts.ts";
import { CALL_WEEK_JOBS } from "../../../src/scheduled/call-week-jobs.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { aCallOfAKind, KIND } from "../calls/a-kind-to-call-by.ts";
import { PERSON, run } from "../calls/someone-to-call.ts";

const alertOnce = vi.fn(() => Promise.resolve());
const resolveAlert = vi.fn(() => Promise.resolve());
/** The Monday after the week of the call, in India. */
const onMonday = (at = "2026-10-12T03:58:00Z") =>
  CALL_WEEK_JOBS[0]?.run({
    env,
    deps: { now: () => new Date(at), alertOnce, resolveAlert },
    log: createLogger(),
  } as unknown as CronContext);

beforeEach(async () => {
  vi.clearAllMocks();
  const ringing = await aCallOfAKind({
    scorecard: [{ key: "asked", question: "Did it ask?", yes_when: "It asked" }],
    never: ["Said a price"],
  });
  await ringing.minute(1);
  ringing.ends({ scored: { lines: { asked: "yes" }, broken: [0] }, transcript: [{ who: "person", said: "Kal aana" }] });
  await ringing.minute(10);
});

it("tells the kind's team its calls, its score and its rules broken, with nobody's name or words", async () => {
  await onMonday();
  const key = `call_week_care:${KIND}:2026-10-05`;
  expect(alertOnce).toHaveBeenCalledExactlyOnceWith({
    key,
    message: `Look at last week's calls of the kind “${KIND}”: 1 of 1 answered, average score 0, a rule broken on 1.`,
    link: `/calls/weeks/${KIND}?week=2026-10-05`,
  });
  expect(alertDepartment(alertKind(key))).toBe("customer_care");
  const name = await env.DB.prepare("SELECT name FROM people WHERE id = ?1").bind(PERSON).first<string>("name");
  expect(JSON.stringify(alertOnce.mock.calls)).not.toContain(name);
});

it("goes to Growth for a kind of theirs, and says nothing of a week with no call", async () => {
  await run("UPDATE call_kinds SET team = 'growth' WHERE id = ?1", KIND);
  await onMonday();
  expect(alertOnce).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ key: `call_week_growth:${KIND}:2026-10-05` }),
  );
  expect(alertDepartment("call_week_growth")).toBe("growth");
  alertOnce.mockClear();
  await onMonday("2026-10-19T03:58:00Z");
  expect(alertOnce).not.toHaveBeenCalled();
});

it("closes the line of the week before, whichever team had the kind", async () => {
  await onMonday("2026-10-19T03:58:00Z");
  expect(resolveAlert.mock.calls.flat()).toEqual(
    expect.arrayContaining([`call_week_care:${KIND}:2026-10-05`, `call_week_growth:${KIND}:2026-10-05`]),
  );
});
