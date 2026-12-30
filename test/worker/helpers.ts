import { env } from "cloudflare:workers";
import { createApp } from "../../src/app.ts";
import type { EnvironmentName, Providers, Surface } from "../../src/config/environments.ts";
import type { RazorpaySettings, Settings } from "../../src/config/settings.ts";
import type { Dependencies } from "../../src/dependencies.ts";
import type { App } from "../../src/http/context.ts";
import { saltedHash } from "../../src/lib/hash.ts";
import { toE164 } from "../../src/lib/mobile.ts";
import { createLogger } from "../../src/log.ts";
import { TASK_GROUPS } from "../../src/policy/tasks.ts";
import { handleRazorpayBatch } from "../../src/queues/razorpay.ts";
import { LOCAL_CONFIG, LOCAL_SETTINGS, NOW, fakeDependencies, fakeQueue, provedNumberCode } from "./basics.ts";
import { fakeBatch } from "./batches.ts";
import { outsideContract } from "./contract.ts";
import { anAddress } from "./fixtures/index.ts";

// What a test that calls the app needs: the app with every route, and all that basics.ts holds.

export * from "./basics.ts";
export { eraseByMobile } from "./erasing.ts";

/**
 * A site booking as the site sends it: with the code that proved the number it books with, entered at NOW. A body
 * naming its own `number_code_id`, even as undefined, keeps it.
 */
export async function withProof<T extends { mobile: string }>(body: T): Promise<T | (T & { number_code_id: string })> {
  if ("number_code_id" in body) return body;
  const mobile = toE164(body.mobile);
  if (mobile === null) return body;
  return { ...body, number_code_id: await provedNumberCode(mobile) };
}

/**
 * The address a client saved in the app, which they must have before any slot is held (ADR 0079). Its pincode is
 * served, unless the test set it up otherwise first: no slot is held at an address we do not come to.
 */
export async function savedAddress(personId: string, pincode = "122018"): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at)
     VALUES (?1, 'Sector 65', 'Gurgaon', 1, '2026-09-01T18:30:00.000Z')
     ON CONFLICT (pincode) DO NOTHING`,
  )
    .bind(pincode)
    .run();
  await anAddress(personId, { pincode });
}

/** A fresh app (and so a fresh identity cache) per test. */
export function appFor(
  environment: EnvironmentName = "local",
  deps: Dependencies = fakeDependencies(),
  settings: Partial<Settings> = {},
  surface: Surface = "public",
  providers: Partial<Providers> = {},
): App {
  const config = {
    ...LOCAL_CONFIG,
    environment,
    settings: { ...LOCAL_SETTINGS, ...settings },
    providers: { ...LOCAL_CONFIG.providers, ...providers },
  };
  return createApp(config, () => deps, surface);
}

/** Calls the app as a browser would. Every answer is held to the reply its route documents (test/worker/contract.ts). */
export async function request(
  app: App,
  path: string,
  init?: RequestInit,
  bindings: Partial<Env> = {},
  context?: Parameters<App["request"]>[3],
): Promise<Response> {
  const response = await app.request(`https://maneman.test${path}`, init, { ...env, ...bindings }, context);
  const errors = await outsideContract(app, (init?.method ?? "GET").toUpperCase(), path, response);
  if (errors.length > 0) throw new Error(`The route answered outside its documented reply:\n${errors.join("\n")}`);
  return response;
}

/** The database, slow to read a board of tasks, and refusing the first statement that holds `refuses`, where given. */
export function slowBoards(db: D1Database, refuses?: string): D1Database {
  let refused = false;
  const slow: Pick<D1Database, "prepare" | "batch"> = {
    prepare: (sql) => {
      // Once, as a connection lost for one call.
      if (refuses !== undefined && !refused && sql.includes(refuses)) {
        refused = true;
        throw new Error("D1_ERROR: Network connection lost.");
      }
      return db.prepare(sql);
    },
    batch: async <T = unknown>(statements: D1PreparedStatement[]) => {
      // A board is a statement a group; nothing else sends as many at once.
      if (statements.length >= TASK_GROUPS.length / 2) await new Promise((resolve) => setTimeout(resolve, 100));
      return db.batch<T>(statements);
    },
  };
  return slow as D1Database;
}

/** How many round trips to D1 a request waited on, one after another, as its Server-Timing header says. */
export function d1TripsOf(response: Response): number {
  const timing = response.headers.get("server-timing") ?? "";
  const trips = /desc="(\d+) round trips"/.exec(timing)?.[1];
  if (trips === undefined) throw new Error(`no D1 round trips in Server-Timing "${timing}"`);
  return Number(trips);
}

/** What the webhook tests sign Razorpay's events with. */
export const RAZORPAY_WEBHOOK_SECRET = "a-razorpay-webhook-secret-for-tests";

/** Razorpay's keys as the webhook tests set them. */
export const RAZORPAY: RazorpaySettings = {
  keyId: "rzp_test_abc",
  keySecret: "key-secret",
  webhookSecret: RAZORPAY_WEBHOOK_SECRET,
};

/** What a webhook delivery carries besides its event. */
export interface RazorpayDelivery {
  /** X-Razorpay-Event-Id; null sends none, as a delivery the webhook then knows by its body's hash. */
  readonly eventId?: string | null;
  /** What the body is signed with: the settings' webhook secret, unless the test forges a delivery; null signs nothing. */
  readonly secret?: string | null;
  readonly deps?: Dependencies;
  readonly settings?: Partial<Settings>;
  readonly bindings?: Partial<Env>;
}

/**
 * Razorpay's event, signed as Razorpay signs it, delivered to the webhook, and what it queued applied by the queue's
 * consumer, as the queue would deliver it at once; a string is sent as the body it is. `retried` says the consumer
 * asked to try the event again later, as for a refund that came before its payment, and `again` is that next try.
 */
export async function deliverRazorpay(
  event: object | string,
  delivery: RazorpayDelivery = {},
): Promise<Response & { readonly retried: boolean; readonly again: () => Promise<boolean> }> {
  const settings = { razorpay: RAZORPAY, ...delivery.settings };
  const deps = delivery.deps ?? fakeDependencies();
  const app = appFor("local", deps, settings, "public");
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const secret =
    delivery.secret === undefined ? (settings.razorpay?.webhookSecret ?? RAZORPAY_WEBHOOK_SECRET) : delivery.secret;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (secret !== null) headers["X-Razorpay-Signature"] = await saltedHash(secret, body);
  if (delivery.eventId !== null) headers["X-Razorpay-Event-Id"] = delivery.eventId ?? `evt_${crypto.randomUUID()}`;
  const queue = fakeQueue();
  const bindings: Partial<Env> = { RAZORPAY_QUEUE: queue, ...delivery.bindings };
  const response = await request(app, "/api/hooks/razorpay", { method: "POST", body, headers }, bindings);
  const config = { ...LOCAL_CONFIG, settings: { ...LOCAL_SETTINGS, ...settings } };
  /** The queue delivering what the webhook queued, for its `attempts`th time: whether its consumer asked to retry. */
  const apply = async (attempts: number) => {
    const batch = fakeBatch("mm-razorpay-local", queue.sent, { attempts });
    await handleRazorpayBatch({ batch, env: { ...env, ...bindings }, config, deps, log: createLogger() });
    return batch.messages.some((message) => message.retry.mock.calls.length > 0);
  };
  let attempts = 1;
  const retried = await apply(attempts);
  return Object.assign(response, { retried, again: () => apply((attempts += 1)) });
}

/**
 * A first fit of the client's, done and photographed a month before NOW: what Refer opens on, and what their own
 * card is made from (src/routes/client/refer.ts). Its ID.
 */
export async function fittedAndPhotographed(personId: string): Promise<string> {
  const id = crypto.randomUUID();
  const start = new Date(NOW.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const set = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, window_start, window_end, status, fsm_status,
         fsm_modified_at, synced_at, first_seen_at)
       VALUES (?1, ?2, ?3, 'first_fit', ?4, ?4, 'completed', 'Completed', ?4, ?4, ?4)`,
    ).bind(id, `fsm-${id}`, personId, start),
    env.DB.prepare("INSERT INTO photo_sets (id, appointment_id, phase, created_at) VALUES (?1, ?2, 'after', ?3)").bind(
      set,
      id,
      start,
    ),
    env.DB.prepare(
      `INSERT INTO photos (id, photo_set_id, angle, r2_key, content_type, bytes, taken_at, created_at)
       VALUES (?1, ?2, 'front', ?3, 'image/jpeg', 1000, ?4, ?4)`,
    ).bind(crypto.randomUUID(), set, `visits/${id}/after-front.jpg`, start),
  ]);
  return id;
}
