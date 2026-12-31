// Idempotency-Key support (docs/decisions/0011-lead-api.md). A client that retries a request with the same key
// within 24 hours gets the first response back instead of creating a second lead or booking. The key is reserved
// before the work starts, so two simultaneous retries cannot both do the work.

import { z } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { actorOf } from "./audit.ts";
import type { AppEnv } from "./context.ts";
import { ERROR_STATUS, refuse, type ErrorCode } from "./errors.ts";
import type { Logger } from "../log.ts";
import { sha256Hex } from "../lib/hash.ts";
import { DAY_MS, MINUTE_MS } from "../lib/durations.ts";
import { storedJson } from "../lib/stored-json.ts";

const TTL_MS = DAY_MS;

/** A request still unfinished this long after reserving its key has died on the way, so a retry may take the key. */
const LEASE_MS = 2 * MINUTE_MS;

/** The optional header a client names one submission with, so sending it again is answered, not done twice. */
export const IdempotencyKeyHeaderSchema = z.object({ "idempotency-key": z.string().min(8).max(200).optional() });

type IdempotencyStart =
  /** First time: do the work, then finish or abandon the key. */
  | { readonly kind: "new" }
  /** Done before: send this stored response again. */
  | { readonly kind: "replay"; readonly body: unknown; readonly status: number }
  /** The first request with this key has not finished yet. */
  | { readonly kind: "in_progress" }
  /** The key was used before with a different request body, or by someone else. */
  | { readonly kind: "key_reused" }
  /** Done before, by nobody its answer names: it is played back to no one, and may be this caller's. */
  | { readonly kind: "unnamed" };

interface IdempotencyRecord {
  readonly key: string;
  readonly route: string;
  readonly requestHash: string;
  /** When this request reserved the key: finishing or abandoning touches only its own reservation. */
  readonly reservedAt: string;
  /** Who made it, as a digest, where its answer is for them alone; none on the public forms, which know nobody. */
  readonly by?: string;
}

/**
 * The request as its key compares it. The Turnstile token is left out: the page asks for a new one on every press, so
 * a retry after a lost answer is still the same request.
 */
function requestHash(request: object): Promise<string> {
  const { turnstile_token, ...sent } = request as { turnstile_token?: unknown };
  return sha256Hex(JSON.stringify(sent));
}

/** Frees the key once its answer has expired, or once the request that reserved it has died without finishing. */
async function freeStaleKey(db: D1Database, record: IdempotencyRecord, now: Date): Promise<void> {
  const expiredBefore = new Date(now.getTime() - TTL_MS).toISOString();
  const abandonedBefore = new Date(now.getTime() - LEASE_MS).toISOString();
  await db
    .prepare(
      `DELETE FROM idempotency WHERE key = ?1 AND route = ?2
         AND (created_at < ?3 OR (response_json IS NULL AND created_at < ?4))`,
    )
    .bind(record.key, record.route, expiredBefore, abandonedBefore)
    .run();
}

async function startIdempotent(db: D1Database, record: IdempotencyRecord, now: Date): Promise<IdempotencyStart> {
  await freeStaleKey(db, record, now);

  const reserved = await db
    .prepare(
      `INSERT INTO idempotency (key, route, request_hash, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (key, route) DO NOTHING RETURNING key`,
    )
    .bind(record.key, record.route, record.requestHash, record.reservedAt)
    .first();
  if (reserved !== null) return { kind: "new" };

  const existing = await db
    .prepare("SELECT request_hash, response_json FROM idempotency WHERE key = ?1 AND route = ?2")
    .bind(record.key, record.route)
    .first<{ request_hash: string; response_json: string | null }>();
  if (existing === null) return { kind: "in_progress" }; // abandoned between our two statements; the client retries
  if (existing.request_hash !== record.requestHash) return { kind: "key_reused" };
  if (existing.response_json === null) return { kind: "in_progress" };

  const stored = storedJson(KEPT_ANSWER, existing.response_json, "idempotency.response_json");
  if (record.by !== undefined && stored.by !== record.by) {
    return { kind: stored.by === undefined ? "unnamed" : "key_reused" };
  }
  return { kind: "replay", body: stored.body, status: stored.status };
}

/** A success's answer as finishIdempotent keeps it, and who made it. */
const KEPT_ANSWER = z.object({ status: z.number().int(), body: z.unknown(), by: z.string().optional() });

/**
 * A success's answer, kept beside its status: every public keyed route answers a 201, a console write its own. False
 * where the key is no longer this request's, as another took it once its lease was over.
 */
async function finishIdempotent(
  db: D1Database,
  record: IdempotencyRecord,
  body: unknown,
  status = 201,
): Promise<boolean> {
  const { meta } = await db
    .prepare("UPDATE idempotency SET response_json = ?4 WHERE key = ?1 AND route = ?2 AND created_at = ?3")
    .bind(record.key, record.route, record.reservedAt, JSON.stringify({ status, body, by: record.by }))
    .run();
  return meta.changes === 1;
}

/** Releases the key after a failure, so the client's retry can do the work. */
async function abandonIdempotent(db: D1Database, record: IdempotencyRecord): Promise<void> {
  await db
    .prepare("DELETE FROM idempotency WHERE key = ?1 AND route = ?2 AND created_at = ?3")
    .bind(record.key, record.route, record.reservedAt)
    .run();
}

/**
 * Writes the key once the work is done. A failure here is logged, not thrown: the work happened and is answered, and
 * a key left reserved is freed by its lease.
 */
async function settleKey(log: Logger, record: IdempotencyRecord, write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    log.error("idempotency_key_not_settled", { route: record.route, error });
  }
}

/** What a keyed handler's work comes to: a success with the body it answers, or a refusal. */
type Outcome = { readonly ok: true; readonly body: unknown } | { readonly ok: false };
type Success<O extends Outcome> = Extract<O, { readonly ok: true }>;

const succeeded = <O extends Outcome>(outcome: O): outcome is Success<O> => outcome.ok;

/** What a keyed request came to. */
type KeyedRun<O extends Outcome> =
  /** The key was used before for this same request: its first success, to answer again. */
  | { readonly kind: "replay"; readonly body: Success<O>["body"] }
  /** The first request with this key is still running. */
  | { readonly kind: "in_progress" }
  /** The key came before with a different request. */
  | { readonly kind: "key_reused" }
  /** The work ran now. */
  | { readonly kind: "ran"; readonly outcome: O };

/**
 * Runs `work` once for the request's Idempotency-Key. A stored success is answered before the work runs, so before its
 * Turnstile check. Only a success is kept: a refusal, or a throw, frees the key, so a retry can succeed. Without a key
 * the work just runs.
 */
export async function onceForKey<O extends Outcome>(
  c: Context<AppEnv>,
  keyed: { readonly route: string; readonly key: string | undefined; readonly request: object },
  work: () => Promise<O>,
): Promise<KeyedRun<O>> {
  if (keyed.key === undefined) return { kind: "ran", outcome: await work() };

  const { log } = c.var;
  const db = c.env.DB;
  const now = c.var.deps.now();
  const record: IdempotencyRecord = {
    key: keyed.key,
    route: keyed.route,
    requestHash: await requestHash(keyed.request),
    reservedAt: now.toISOString(),
  };
  const start = await startIdempotent(db, record, now);
  if (start.kind === "replay") return { kind: "replay", body: start.body as Success<O>["body"] };
  if (start.kind !== "new") return { kind: start.kind === "in_progress" ? "in_progress" : "key_reused" };

  let outcome: O;
  try {
    outcome = await work();
  } catch (error) {
    await settleKey(log, record, () => abandonIdempotent(db, record));
    throw error;
  }
  if (succeeded(outcome)) await settleKey(log, record, () => finishIdempotent(db, record, outcome.body));
  else await settleKey(log, record, () => abandonIdempotent(db, record));
  return { kind: "ran", outcome };
}

/** A keyed handler's refusal: its code, which carries its status (ERROR_STATUS), and the fields it names. */
interface KeyedRefusal {
  readonly ok: false;
  readonly code: ErrorCode;
  readonly fields?: readonly string[];
}

/** A keyed run answered: its first success again, the key's conflict, its success now with 201, or its refusal. */
export function answerKeyed<Body, Refused extends KeyedRefusal>(
  c: Context<AppEnv>,
  run: KeyedRun<{ readonly ok: true; readonly body: Body } | Refused>,
) {
  if (run.kind === "replay") return c.json(run.body, 201);
  if (run.kind === "in_progress") return refuse(c, "idempotency_in_progress");
  if (run.kind === "key_reused") return refuse(c, "idempotency_key_reused");
  const { outcome } = run;
  if (outcome.ok) return c.json(outcome.body, 201);
  // Narrowed from the union, the refusal loses its own codes; it is the Refused it was.
  return refuse(c, outcome.code as Refused["code"], outcome.fields);
}

/**
 * The empty answer of a write that landed where what it changed could not be read after it. Its key is kept as a
 * success's is, so the press sent again does not write twice.
 */
export function writtenUnread(c: Context<AppEnv>) {
  c.set("writtenUnread", true);
  return c.body(null, 204);
}

/**
 * A console write named by an Idempotency-Key, made once: the console sends a write again under its key only when the
 * first one's answer never came, so a key seen before is answered as it was, its success kept for a day. A refusal,
 * or a throw, frees the key, as for the public forms, and so does a success with nothing in it, unless its route says
 * what it wrote could not be read (writtenUnread). A write without a key just runs. An answer holds what its caller may
 * see, so it is played back to them alone: to anyone else the key is used. One that names nobody is unconfirmed, so the
 * console keeps its key and the write is not made twice.
 */
export const keyedWrite: MiddlewareHandler<AppEnv> = async (c, next) => {
  const key = c.req.header("Idempotency-Key");
  if (c.req.method === "GET" || c.req.method === "HEAD" || key === undefined) {
    await next();
    return undefined;
  }
  if (key.length < 8 || key.length > 200) return refuse(c, "invalid_request", ["Idempotency-Key"]);
  const db = c.env.DB;
  const now = c.var.deps.now();
  const { kind, id } = actorOf(c);
  const record: IdempotencyRecord = {
    key,
    route: `${c.req.method} ${new URL(c.req.url).pathname}`,
    requestHash: await sha256Hex(await c.req.raw.clone().text()),
    reservedAt: now.toISOString(),
    by: await sha256Hex(JSON.stringify([kind, id])),
  };
  const start = await startIdempotent(db, record, now);
  if (start.kind === "replay") {
    return start.status === 204 ? c.body(null, 204) : c.json(start.body, start.status as ContentfulStatusCode);
  }
  if (start.kind === "in_progress") return refuse(c, "idempotency_in_progress");
  if (start.kind === "key_reused") return refuse(c, "idempotency_key_reused");
  if (start.kind === "unnamed") return refuse(c, "unconfirmed");
  const held = { asUnconfirmed: false };
  c.set("keepUnconfirmed", async () => {
    const refusal = refuse(c, "unconfirmed");
    held.asUnconfirmed = await finishIdempotent(db, record, await refusal.json(), refusal.status);
    if (!held.asUnconfirmed) throw new Error("the key was taken by another request");
  });
  try {
    await next();
  } catch (error) {
    if (!held.asUnconfirmed) await settleKey(c.var.log, record, () => abandonIdempotent(db, record));
    throw error;
  }
  const { res } = c;
  if (held.asUnconfirmed && res.status === ERROR_STATUS.unconfirmed) return undefined;
  const isEmpty = c.var.writtenUnread === true;
  const kept = isEmpty || (res.ok && (res.headers.get("Content-Type") ?? "").includes("application/json"));
  if (!kept) {
    await settleKey(c.var.log, record, () => abandonIdempotent(db, record));
    return undefined;
  }
  const body: unknown = isEmpty ? null : await res.clone().json();
  await settleKey(c.var.log, record, () => finishIdempotent(db, record, body, res.status));
  return undefined;
};
