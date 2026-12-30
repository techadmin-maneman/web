// Who is behind a call to the ops console, and the record of each call (docs/decisions/0031-access-and-audit.md),
// and the record of what a signed-in client or technician does. The log itself is src/domain/platform/audit.ts.

import type { Context, Next } from "hono";
import { createMiddleware } from "hono/factory";
import { matchedRoutes } from "hono/route";
import { z } from "zod";
import {
  auditStatement,
  auditStatementUnlessRepeated,
  type AuditAction,
  type AuditActor,
  type AuditEntry,
  type Written,
} from "../domain/platform/audit.ts";
import { MINUTE_MS } from "../lib/durations.ts";
import type { AccessIdentity } from "../providers/cloudflare-access.ts";
import type { AppEnv } from "./context.ts";
import { refuse } from "./errors.ts";

/** A GET of one path by one member of staff within this many minutes of the last is the same look. */
const REPEAT_LOOK_MINUTES = 10;

/** Say nothing of anyone: whether the Worker and its database are up, and the dispatch board's version number. */
const UNAUDITED_ROUTES = new Set(["/api/health", "/api/dispatch/version"]);

/** The routes that open one client's record, one visit, one hold or one AI call, and what the `:id` in them names. */
const SUBJECT_ROUTES: readonly { readonly prefix: string; readonly kind: string }[] = [
  { prefix: "/api/clients/:id", kind: "person" },
  { prefix: "/api/leads/:id", kind: "person" },
  { prefix: "/api/visits/:id", kind: "appointment" },
  // The client app's and the technician app's names for a visit, and a hold on a slot.
  { prefix: "/api/appointments/:id", kind: "appointment" },
  { prefix: "/api/tech/jobs/:id", kind: "appointment" },
  { prefix: "/api/holds/:id", kind: "hold" },
  { prefix: "/api/calls/:id", kind: "call" },
];

/** The looks, a GET each, that may name one client in the query, and not in the path: the word each names them under. */
const CLIENT_IN_QUERY: ReadonlyMap<string, string> = new Map([
  ["/api/visits/availability", "client"],
  ["/api/conversations", "person"],
  ["/api/tasks", "person"],
  ["/api/activity", "person"],
]);

/**
 * A signed-in client's or technician's calls that write nothing to the log: a photograph's bytes going up, whose step
 * is written when the phone records it, an address being typed, which changes nothing, and where a technician is,
 * sent every two minutes on a visit and kept no longer than it (docs/decisions/0248-safety.md).
 */
const UNAUDITED_SESSION_CALLS = new Set([
  "PUT /api/tech/photos/:token",
  "PUT /api/tech/photos/:token/small",
  "PUT /api/tech/door-photos/:token",
  "POST /api/address/suggestions",
  "POST /api/tech/jobs/:id/position",
  "POST /api/tech/sos/:id/position",
]);

/** The calls that, sent with `confirm: false`, answer with what they would do and change nothing. */
export const ASKING_CALLS: ReadonlySet<string> = new Set([
  "POST /api/appointments/:id/cancel",
  "POST /api/visits/:id/cancel",
  "POST /api/pincodes/:pin/launch",
  "POST /api/cohorts/:id/sends",
  "POST /api/lead-groups/:id/sends",
]);

const ID = z.uuid();
/** A path's IDs that are not ours to keep: a call provider's own, by which a test of a call could be read again. */
const NOT_KEPT: ReadonlySet<string> = new Set([":call"]);

/** Who Access let in, as the audit log names them: a member of staff by e-mail, or a service token by its client ID. */
function auditActorOf(identity: AccessIdentity): AuditActor {
  return identity.kind === "staff" ? { kind: "staff", id: identity.email } : { kind: "service", id: identity.clientId };
}

/** An audit entry for a call the signed-in client made, with the client as its actor. */
export const clientAudit = (
  personId: string,
  requestId: string,
  entry: Pick<AuditEntry, "action" | "subject" | "detail">,
) => ({
  surface: "client" as const,
  actor: { kind: "client" as const, id: personId },
  requestId,
  ...entry,
});

/** Who is behind the call, a member of staff or a service token; requireAccess has set it on every ops route. */
export function actorOf(c: Context<AppEnv>): AuditActor {
  const identity = c.var.accessIdentity;
  if (identity === undefined) throw new Error("ops routes run after requireAccess");
  return auditActorOf(identity);
}

/** Who writes a change from the console, for which request, and when: what its audit entry names. */
export const written = (c: Context<AppEnv>): Written => ({
  actor: actorOf(c),
  requestId: c.var.requestId,
  now: c.var.deps.now(),
});

export function staffMemberOf(c: Context<AppEnv>): AuditActor | null {
  const actor = actorOf(c);
  return actor.kind === "staff" ? actor : null;
}

/** The pattern of the route that answers the call, or null when none does and the call ends as not found. */
function answeringRoute(c: Context<AppEnv>): string | null {
  const last = matchedRoutes(c).at(-1);
  if (last === undefined || last.method === "ALL") return null;
  return last.path;
}

/** The path's parameters that are IDs, by name. Anything else typed into a path, a mobile number say, is left out. */
function idsInPath(route: string, path: string): Map<string, string> {
  const given = path.split("/");
  const ids = new Map<string, string>();
  route.split("/").forEach((part, index) => {
    const value = ID.safeParse(given[index]);
    if (part.startsWith(":") && !NOT_KEPT.has(part) && value.success) ids.set(part.slice(1), value.data);
  });
  return ids;
}

/** Whose client record, or which visit, hold or AI call, the call opens, if it opens one. */
function subjectOf(c: Context<AppEnv>, route: string, ids: Map<string, string>): AuditEntry["subject"] {
  const inQuery = CLIENT_IN_QUERY.get(route);
  if (inQuery !== undefined && c.req.method === "GET") {
    // The route may take it with a space about it, as one pasted has.
    const client = ID.safeParse(c.req.query(inQuery)?.trim());
    return client.success ? { kind: "person", id: client.data } : undefined;
  }
  const opened = SUBJECT_ROUTES.find(({ prefix }) => route === prefix || route.startsWith(`${prefix}/`));
  const id = ids.get("id");
  if (opened === undefined || id === undefined) return undefined;
  return { kind: opened.kind, id };
}

/** The entry for a call: who made it, whose record or which visit it opens, and the path called, IDs only. */
function callEntry(
  c: Context<AppEnv>,
  call: { readonly actor: AuditActor; readonly action: AuditAction; readonly route: string },
  more: Readonly<Record<string, string | boolean>> = {},
): AuditEntry {
  const ids = idsInPath(call.route, c.req.path);
  const path = call.route.replace(/:(\w+)/g, (placeholder, name: string) => ids.get(name) ?? placeholder);
  return {
    surface: c.var.surface,
    actor: call.actor,
    action: call.action,
    subject: subjectOf(c, call.route, ids),
    requestId: c.var.requestId,
    detail: { method: c.req.method, route: call.route, path, ...more },
  };
}

/**
 * Writes the call's entry before the handler runs, or refuses the call when it cannot. A look's entry is written while
 * its handler reads, and its answer waits for the entry: nothing is answered whose entry was not written, and the look
 * costs no round trip of its own (docs/decisions/0350-the-consoles-speed.md).
 */
async function writtenFirst(c: Context<AppEnv>, entry: AuditEntry, next: Next) {
  if (c.req.method === "GET") return writtenAlongside(c, entry, next);
  // Never write to a database not proven to be this environment's.
  const database = await c.var.checkIdentity(c.env.DB, c.var.config.environment);
  if (database.state !== "ok") return next();

  try {
    await recordCall(c.env.DB, entry, c.req.method, c.var.deps.now());
  } catch (error) {
    c.var.log.error("audit_write_failed", { action: entry.action, error });
    return refuse(c, "unavailable");
  }
  await next();
  if (c.req.method !== "GET" && c.res.status >= 400) await recordRefusal(c, entry);
}

/** A look's entry written beside its handler; the answer is refused when the entry could not be written. */
async function writtenAlongside(c: Context<AppEnv>, entry: AuditEntry, next: Next) {
  const writing = lookWritten(c, entry);
  await next();
  if (await writing) return;
  c.res = undefined;
  c.res = refuse(c, "unavailable");
}

/** Whether the look's entry stands written, or need not be: a database not proven this environment's is never written. */
async function lookWritten(c: Context<AppEnv>, entry: AuditEntry): Promise<boolean> {
  try {
    const database = await c.var.checkIdentity(c.env.DB, c.var.config.environment);
    if (database.state !== "ok") return true;
    await recordCall(c.env.DB, entry, c.req.method, c.var.deps.now());
    return true;
  } catch (error) {
    c.var.log.error("audit_write_failed", { action: entry.action, error });
    return false;
  }
}

/** That a change was refused, so the log does not read the call written before it ran as done. */
async function recordRefusal(c: Context<AppEnv>, call: AuditEntry): Promise<void> {
  const answer: unknown = await c.res
    .clone()
    .json()
    .catch(() => null);
  const code = (answer as { error?: { code?: unknown } } | null)?.error?.code;
  const refusal: AuditEntry = {
    ...call,
    action: "call.refused",
    detail: { status: String(c.res.status), ...(typeof code === "string" ? { code } : {}) },
  };
  try {
    await auditStatement(c.env.DB, refusal, c.var.deps.now()).run();
  } catch (error) {
    // The refusal already stands: the call changed nothing, whatever the log says of it.
    c.var.log.error("audit_write_failed", { action: refusal.action, error });
  }
}

/**
 * Whether the call only asks what it would do: one of the asking calls, sent with `confirm: false`, which answers with
 * the terms, cancelling a visit's or launching a pincode's, and changes nothing. Any other call is a change, whatever
 * its body says. It is read from a copy, so the route, and the key its write is kept under (./idempotency.ts), read
 * the body as it was sent.
 */
async function onlyAsks(c: Context<AppEnv>, route: string): Promise<boolean> {
  if (!ASKING_CALLS.has(`${c.req.method} ${route}`)) return false;
  if (!(c.req.header("content-type") ?? "").includes("application/json")) return false;
  const body: unknown = await c.req.raw
    .clone()
    .json()
    .catch(() => null);
  return typeof body === "object" && body !== null && (body as { confirm?: unknown }).confirm === false;
}

/**
 * Records each call to an Access-protected surface under the identity that made it, and whose record it opens: a
 * change before the handler runs, a look beside it, its answer waiting for the entry. Follows requireAccess. A GET
 * repeated within ten minutes is not recorded again. A call that only asks is marked so, and the log reads it as a look.
 */
export const auditCall = createMiddleware<AppEnv>(async (c, next) => {
  const identity = c.var.accessIdentity;
  if (identity === undefined) throw new Error("auditCall runs after requireAccess");
  const route = answeringRoute(c);
  if (route === null || UNAUDITED_ROUTES.has(route)) return next();
  const asks: Readonly<Record<string, boolean>> = (await onlyAsks(c, route)) ? { asks: true } : {};
  return writtenFirst(c, callEntry(c, { actor: auditActorOf(identity), action: "ops.call", route }, asks), next);
});

/** The signed-in client or technician behind the call, and the technician's phone. */
function sessionCallerOf(c: Context<AppEnv>): { readonly actor: AuditActor; readonly device?: string } {
  const technician = c.var.technicianSession;
  if (technician !== undefined) {
    return { actor: { kind: "technician", id: technician.technicianId }, device: technician.deviceRowId };
  }
  const client = c.var.clientSession;
  if (client !== undefined) return { actor: { kind: "client", id: client.subjectId } };
  throw new Error("auditSessionCall runs after requireClientSession or requireTechnicianSession");
}

/**
 * Records a signed-in client's or technician's call as auditCall does an ops call, a change before the handler runs and
 * a look beside it: every change either makes, and each job a technician opens, which shows them a client's address
 * and number. No other look
 * is written: the apps ask for Home and the day's list all day. Follows the session's guard (./session-routes.ts).
 */
export const auditSessionCall = createMiddleware<AppEnv>(async (c, next) => {
  const route = answeringRoute(c);
  if (route === null || UNAUDITED_SESSION_CALLS.has(`${c.req.method} ${route}`)) return next();
  const { actor, device } = sessionCallerOf(c);
  const action = actor.kind === "client" ? "client.call" : "tech.call";
  const entry = callEntry(c, { actor, action, route }, device === undefined ? {} : { device });
  // A call that only asks what it would do is a look, as a GET is.
  const looks = c.req.method === "GET" || (await onlyAsks(c, route));
  if (looks && (actor.kind === "client" || entry.subject === undefined)) return next();
  return writtenFirst(c, entry, next);
});

/** A GET only looks, so one repeated within ten minutes is not written again; any other call is written each time. */
async function recordCall(db: D1Database, entry: AuditEntry, method: string, now: Date): Promise<void> {
  if (method !== "GET") {
    await auditStatement(db, entry, now).run();
    return;
  }
  const lastLookFrom = new Date(now.getTime() - REPEAT_LOOK_MINUTES * MINUTE_MS);
  await auditStatementUnlessRepeated(db, entry, now, lastLookFrom).run();
}
