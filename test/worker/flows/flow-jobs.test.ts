// A flow whose version in force cannot be walked (src/scheduled/flow-jobs.ts): it sends nothing, ops are told which and
// why, the job's other flows go on, and the alert is closed once the flow is well.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it, vi } from "vitest";
import { AFTER_DEMO, AFTER_FIT } from "../../../src/domain/flows/after-visit.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { sendDue } from "../../../src/scheduled/flow-jobs.ts";
import { createLogger } from "../../../src/log.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../basics.ts";
import { FIGURES } from "./timed-pass.ts";

/** Two hours past the evening's reminder hour, on the day of the fit. */
const EVENING = new Date("2026-09-21T14:30:00.000Z");

beforeEach(() => markDatabase());

it("sends nothing of a flow that cannot be walked, tells ops, and closes the alert once it is well", async () => {
  const { id = "" } = await aPerson({ mobile_e164: "+919810000093" });
  await aVisit({ person_id: id, type: "first_fit", status: "completed", window_start: "2026-09-21T09:30:00.000Z" });
  const alertOnce = vi.fn(() => Promise.resolve());
  const resolveAlert = vi.fn(() => Promise.resolve());
  const context = {
    env,
    log: createLogger(),
    deps: { now: () => EVENING, alertOnce, resolveAlert },
    inputs: () => Promise.resolve(FIGURES),
  } as unknown as Parameters<typeof sendDue>[0];
  const serve = () => sendDue(context, [AFTER_DEMO, AFTER_FIT], { hours: DAY_BEFORE_REMINDER_HOUR, requestId: "test" });
  await env.DB.prepare("DELETE FROM flow_versions WHERE flow_id = 'fit' AND version = 1").run();
  const kept = await env.DB.prepare("SELECT definition FROM flow_versions WHERE flow_id = 'fit'").first("definition");
  const define = (definition: unknown) =>
    env.DB.prepare("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'fit'").bind(definition).run();

  await define("{}");
  expect(await serve()).toBe(0);
  expect(alertOnce).toHaveBeenCalledExactlyOnceWith({
    key: "flow_stopped:fit",
    message: expect.stringContaining('the "After a fit" WhatsApp flow') as string,
  });
  expect(resolveAlert.mock.calls).toEqual([["flow_stopped:after"]]);

  await env.DB.prepare("UPDATE flow_versions SET in_force_at = NULL WHERE flow_id = 'fit'").run();
  await serve();
  expect(alertOnce).toHaveBeenLastCalledWith({
    key: "flow_stopped:fit",
    message: expect.stringMatching(/the "After a fit" WhatsApp flow.*it has no published version/) as string,
  });

  await env.DB.prepare("UPDATE flow_versions SET in_force_at = ?1 WHERE flow_id = 'fit'").bind(NOW.toISOString()).run();
  await define(kept);
  expect(await serve()).toBe(1);
  expect(resolveAlert).toHaveBeenCalledWith("flow_stopped:fit");
  expect(alertOnce).toHaveBeenCalledTimes(2);
});
