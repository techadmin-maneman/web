// What every handler is given: the Worker's bindings, and what src/app.ts sets on each request. Kept apart from
// src/app.ts, which imports every route, so that a route importing these types does not import every other route.

import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Surface } from "../config/environments.ts";
import type { Dependencies } from "../dependencies.ts";
import type { ReadOpsInputs } from "../domain/platform/ops-settings.ts";
import type { Session } from "../domain/sign-in/sessions.ts";
import type { CallerAccess } from "../policy/access.ts";
import type { RouteNeed } from "../policy/route-need.ts";
import type { IdentityCheck, StaticConfig } from "../guard.ts";
import type { Logger } from "../log.ts";
import type { AccessIdentity } from "../providers/cloudflare-access.ts";
import type { TechnicianSession } from "./technician-session.ts";

/** What every handler can read from `c.env` and `c.var`. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    /** When the request came in, read before anything is waited for. */
    cameAt: Date;
    log: Logger;
    config: StaticConfig;
    deps: Dependencies;
    checkIdentity: IdentityCheck;
    /** The business inputs ops set, cached per isolate (ADR 0061). */
    readOpsInputs: ReadOpsInputs;
    surface: Surface;
    /** Set on the ops surface by requireAccess. */
    accessIdentity?: AccessIdentity;
    /** The caller as the Staff list sees them, read once per call by src/http/staff-access.ts. */
    staffAccess?: CallerAccess;
    /** What the route asks of its caller, Growth included where it is about a lead, read once by src/http/staff-access.ts. */
    routeNeed?: RouteNeed;
    /** Set on the client surface's session routes by requireClientSession. */
    clientSession?: Session;
    /** Set on the technician surface's session routes by requireTechnicianSession. */
    technicianSession?: TechnicianSession;
    /** Set on a call the usage forwarder answered, which has no request line (src/routes/public/usage-forward.ts). */
    forwarded?: true;
    /** Set on a write that landed and could not be read after it, whose key is kept (src/http/idempotency.ts). */
    writtenUnread?: true;
    /**
     * On a write named by a key: keeps `unconfirmed` as its answer, before something outside is asked to act. Whatever
     * fails from then on, the same write sent again is answered so, and never acts twice; its own success takes its place.
     */
    keepUnconfirmed?: () => Promise<void>;
  };
};

export type App = OpenAPIHono<AppEnv>;

export const REQUEST_ID_HEADER = "X-Request-Id";
