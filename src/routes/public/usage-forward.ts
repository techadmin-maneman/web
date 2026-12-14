// PostHog's calls from the site's and the app's pages, made to our own host (the library's api_host is
// <origin>/api/usage) and carried to PostHog's EU hosts, so the pages' content security policy names no other host
// (docs/posthog/SPIKE.md). Only the four calls the library makes are forwarded (src/config/usage.ts); anything else
// under /api/usage is a 404, so this is no door to the rest of PostHog's API.
//
// What goes on is the method, the query, the body with its content type and encoding, and the visitor's address as
// X-Forwarded-For, which PostHog places them by. Their cookies stay here, and nothing of PostHog's headers comes
// back but the content type. An address is held to a rate by a Workers rate limiting binding keyed on its salted
// hash, never by D1, which a page's every batch would otherwise write to.
//
// It calls fetch itself, not vendorFetch: a recorded visit sends a batch every few seconds, and a vendor_call line
// for each would bury the log. A call it answers leaves out its request line too (src/app.ts); a failure is one
// usage_forward_failed line, which says PostHog's status or the error's kind, never an address.
//
// Beside it, on the public host alone, the check a site page makes before it measures a visitor again under the key it
// kept (src/domain/analytics/usage-key.ts), held to the same rate.

import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { USAGE_MOST_BYTES, USAGE_PATHS, USAGE_STUB_CONFIG, type UsagePath } from "../../config/usage.ts";
import { keyStillMeasured, USAGE_KEY_PATTERN } from "../../domain/analytics/usage-key.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { sentByARobot } from "../../http/visit-context.ts";
import { visitorOf } from "../../http/visitor.ts";

const PREFIX = "/api/usage";

const TIMEOUT_MS = 10_000;

/** What of the page's request PostHog is given besides its body: what it needs to read the body. */
const PASSED_HEADERS = ["Content-Type", "Content-Encoding"] as const;

/** A PostHog project's public token, which the settings call names in its path. */
const TokenParams = z.object({ token: z.string().regex(/^phc_\w{6,80}$/) });

/** The project's settings, as PostHog writes them: the library reads them, and nothing here does. */
const UsageConfigSchema = z.record(z.string(), z.unknown()).openapi("UsageConfig");

const routeOf = (usage: UsagePath) =>
  createRoute({
    method: usage.method,
    path: `${PREFIX}${usage.path}`,
    summary: usage.method === "get" ? "PostHog's settings for its project" : "Send PostHog a batch of usage",
    description:
      "Forwarded to PostHog's EU host where POSTHOG_PROVIDER is posthog, answered by the stand-in where it is stub, " +
      "and a 404 where it is none. A batch is the library's own gzipped body, sent as text/plain, or the site's first " +
      "view of a page, sent as JSON; at most 1 MiB.",
    request: { params: usage.method === "get" ? TokenParams : z.object({}) },
    responses: {
      200:
        usage.method === "get"
          ? {
              description: "The project's settings, from PostHog or the stand-in",
              content: { "application/json": { schema: UsageConfigSchema } },
            }
          : { description: "PostHog's answer, or the stand-in's" },
      400: errorResponse("invalid_request: a body over 1 MiB, or a token that is not one"),
      403: errorResponse("forbidden_origin: sent from another site's page"),
      404: errorResponse("not_found: PostHog is switched off here"),
      429: errorResponse("rate_limited: this address has sent as many calls as it may this minute"),
      503: errorResponse("unavailable: PostHog did not answer, or refused the call"),
    },
  });

async function forward(c: Context<AppEnv>, usage: UsagePath): Promise<Response> {
  const mode = c.var.config.providers.POSTHOG_PROVIDER;
  if (mode === "none") return refuse(c, "not_found");
  // Our pages call their own host. Another site's could send its own PostHog through ours, past an ad blocker: its
  // browsers say so in Sec-Fetch-Site, which no page can set, however mm-api is reached (the site's local server
  // passes /api/* on under the API's own host). A browser too old to send it names the page's origin; a same-origin
  // GET names none.
  const site = c.req.header("Sec-Fetch-Site");
  const origin = c.req.header("Origin");
  const foreign =
    site === undefined ? origin !== undefined && origin !== new URL(c.req.url).origin : site === "cross-site";
  if (foreign) return refuse(c, "forbidden_origin");
  const { ip, ipHash } = await visitorOf(c);
  const { success } = await c.env.USAGE_FORWARD_LIMIT.limit({ key: ipHash });
  if (!success) return refuse(c, "rate_limited");
  // Null where it is larger than any batch the library sends.
  const body = usage.method === "post" ? await cappedBody(c.req.raw, USAGE_MOST_BYTES) : undefined;
  if (body === null) return refuse(c, "invalid_request", ["body"]);

  // A robot's usage is nobody's: answered as if it were sent, so its page asks no more.
  if (mode === "stub" || (usage.method === "post" && sentByARobot(c))) {
    c.set("forwarded", true);
    return c.json(usage.method === "get" ? USAGE_STUB_CONFIG : { status: 1 });
  }

  const asked = new URL(c.req.url);
  const headers = new Headers();
  for (const name of PASSED_HEADERS) {
    const value = c.req.header(name);
    if (value !== undefined) headers.set(name, value);
  }
  if (ip !== null) headers.set("X-Forwarded-For", ip);
  let answer: Response;
  try {
    answer = await c.var.deps.fetch(`${usage.host}${asked.pathname.slice(PREFIX.length)}${asked.search}`, {
      method: usage.method.toUpperCase(),
      headers,
      ...(body === undefined ? {} : { body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // The error's kind alone: its message may hold the address it was reaching.
    c.var.log.warn("usage_forward_failed", { path: usage.path, error_name: error instanceof Error ? error.name : "" });
    return refuse(c, "unavailable");
  }
  if (!answer.ok) {
    c.var.log.warn("usage_forward_failed", { path: usage.path, status: answer.status });
    return refuse(c, "unavailable");
  }
  const type = answer.headers.get("Content-Type");
  c.set("forwarded", true);
  return c.body(await answer.arrayBuffer(), 200, type === null ? {} : { "Content-Type": type });
}

export function registerUsageForward(app: App): void {
  for (const usage of USAGE_PATHS) app.openapi(routeOf(usage), (c) => forward(c, usage));
}

const UsageKeyCheckSchema = z
  .object({ key: z.string().regex(USAGE_KEY_PATTERN).openapi({ example: "3f2a9c0b7d4e1f6a8b5c2d9e0f1a7b3c" }) })
  .strict()
  .openapi("UsageKeyCheck");

const keyCheckRoute = createRoute({
  method: "post",
  path: `${PREFIX}/key`,
  summary: "Whether a page may measure its visitor again under the key it kept",
  request: { body: { required: true, content: { "application/json": { schema: UsageKeyCheckSchema } } } },
  responses: {
    204: { description: "In use: the page goes on measuring its visitor under it" },
    400: errorResponse("invalid_request: not a key"),
    404: errorResponse(
      "not_found: no key in use by that name: never handed out, forgotten, or its person erased, a test record or " +
        "measured no longer",
    ),
    429: errorResponse("rate_limited: this address has sent as many calls as it may this minute"),
  },
});

export function registerUsageKeyCheck(app: App): void {
  app.openapi(keyCheckRoute, async (c) => {
    const { ipHash } = await visitorOf(c);
    const { success } = await c.env.USAGE_FORWARD_LIMIT.limit({ key: ipHash });
    if (!success) return refuse(c, "rate_limited");
    if (!(await keyStillMeasured(c.env.DB, c.req.valid("json").key))) return refuse(c, "not_found");
    return c.body(null, 204);
  });
}
