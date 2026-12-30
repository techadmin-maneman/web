// What the tests of what the calling provider asks during a call share (free-times-on-a-call.test.ts,
// booking-on-a-call.test.ts): our line, somebody on it, and the question as the provider puts it. Everyone is made up.

import { env } from "cloudflare:workers";
import { eraseAndQueue } from "../../../src/domain/privacy/erasure.ts";
import { createLogger } from "../../../src/log.ts";
import { IMRAN, technician } from "../booking/client-booking-fixtures.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { lineToUs } from "./line-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { aCallTo, MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";
import { LINES } from "./two-providers.ts";

export const TOKEN = "a-calling-token-of-thirty-two-characters";
const ITS_ADDRESS = "13.126.9.249";
export const NEW = "+919810000073";
const [[, make]] = LINES;
/** Monday 5 October is NOW, so times are offered from the day after. */
export const [TUESDAY, FRIDAY] = ["2026-10-06", "2026-10-09"];
export const SERVED = "122018";

interface Said {
  readonly day: string;
  readonly time: string;
  readonly said: string;
}
export interface Answer {
  readonly answer: string;
  readonly times?: readonly Said[];
  readonly visit?: Said;
  readonly area?: string | null;
  readonly messages?: "yes" | "no";
}

/** A line of ours that books demos, a client on record, a technician and the areas. What is logged from then on. */
export async function setUp(): Promise<ReturnType<typeof captureLogs>> {
  const logs = captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await run(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at, area_named_by) VALUES
       ('${SERVED}', 'Sector 65', 'Gurgaon', 1, '2026-09-01', 'ops'), ('110017', 'Saket', 'Delhi', 0, NULL, 'ops')`,
  );
  await approve("calls_to_us", { books: "demo" });
  await run(
    `INSERT INTO call_agents (kind_id, provider, agent_id, live_version, kind_version)
     SELECT 'calls_to_us', 'bolna', 'our-agent', 'live', MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us'`,
  );
  return logs;
}

/** Somebody calls us; what the provider hands back on that call. */
export async function rings(from: string | null = MOBILE): Promise<string> {
  await lineToUs().rings("theirs", from);
  return `${(await env.DB.prepare("SELECT id FROM calls_to_us").first<string>("id")) ?? ""}.0`;
}
/** Whoever is on the call erased, as the console does it. */
export function erase(db = env.DB) {
  const { payments, alertOnce } = fakeDependencies();
  const audit = {
    ...({ surface: "ops", actor: { kind: "system", id: "test" }, action: "person.erase", requestId: null } as const),
    subject: { kind: "person", id: PERSON } as const,
  };
  const options = { audit, payments, alertOnce, calling: null, requestId: "r", now: NOW, log: createLogger() };
  return eraseAndQueue({ ...env, DB: db, CRM_QUEUE: fakeQueue() }, PERSON, options);
}
/** We call them, on the first try; what the provider hands back. */
export async function calls(person = PERSON): Promise<string> {
  await approve("demo_booking", { books: "demo" });
  await aCallTo(person, { state: "placed" }, NOW);
  await run(
    "UPDATE calls SET kind_id = 'demo_booking', kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'demo_booking')",
  );
  return "c-1.1";
}

export interface By {
  readonly token?: string;
  readonly address?: string;
  readonly isOn?: boolean;
  readonly db?: D1Database;
  readonly now?: Date;
  /** The time each time it is asked, where it goes on. */
  readonly clock?: () => Date;
  /** Gathers what is to go on after the answer; without it an answer waits for all of that. */
  readonly after?: Promise<unknown>[];
}
/** What the CRM is told of. */
export const crm = fakeQueue();
export const alerts: string[] = [];
export async function asksWith(
  what: "times" | "demo" | "move",
  body: string,
  { token = TOKEN, address = ITS_ADDRESS, isOn = true, db, now = NOW, clock = () => now, after }: By = {},
) {
  const deps = fakeDependencies({
    now: clock,
    calling: make().provider,
    alertOnce: ({ key }) => {
      alerts.push(key);
      return Promise.resolve();
    },
  });
  const settings = { apiKey: "k", fromNumber: null, webhookToken: isOn ? TOKEN : null, allowlist: [] };
  const response = await request(
    appFor("local", deps, { calling: settings }),
    `/api/hooks/calls/${what}`,
    { method: "POST", body, headers: { Authorization: `Bearer ${token}`, "CF-Connecting-IP": address } },
    { CRM_QUEUE: crm, MESSAGE_QUEUE: fakeQueue(), ...(db === undefined ? {} : { DB: db }) },
    after && {
      waitUntil: (work: Promise<unknown>) => void after.push(work),
      passThroughOnException: () => undefined,
      props: {},
    },
  );
  return { status: response.status, body: await response.json<Answer>() };
}
export const CARE = { answer: "call_care" };
