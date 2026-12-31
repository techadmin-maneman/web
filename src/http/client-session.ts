// The client app's session, from its cookie, mm_app (src/http/session-cookie.ts).

import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./context.ts";
import { findSession, SESSION_TOUCH_MS, touchSession, type Session } from "../domain/sign-in/sessions.ts";
import { refuse } from "./errors.ts";
import { sessionCookie } from "./session-cookie.ts";

const CLIENT = sessionCookie("__Host-mm_app", "mm_app");

export const setClientCookie = CLIENT.set;
export const clearClientCookie = CLIENT.clear;

/** The name the app's login gives its browser (apps/app/src/lib/browser-name.ts), which opens nothing by itself. */
const BROWSER = "__Host-mm_browser";
/** The longest a browser keeps a cookie: past a session's own lifetime. */
const BROWSER_KEPT_S = 400 * 24 * 60 * 60;

/** The browser's name, or null where it has none shaped as one; kept from here on where no page can read or change it. */
export function browserOf(c: Context<AppEnv>): string | null {
  const name = getCookie(c, BROWSER);
  return name !== undefined && /^[A-Za-z0-9_-]{43}$/.test(name) ? name : null;
}
export const keepBrowser = (c: Context<AppEnv>, name: string): void => {
  setCookie(c, BROWSER, name, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: BROWSER_KEPT_S });
};

/** The session the request's cookie names, if it is live. */
export async function clientSessionOf(c: Context<AppEnv>): Promise<Session | null> {
  const token = CLIENT.tokenOf(c);
  if (token === null) return null;
  return findSession(c.env.DB, "client", token, c.var.deps.now());
}

/**
 * Refuses a request without a live session, and moves the session's expiry on
 * (at most hourly). Sets c.var.clientSession.
 */
export const requireClientSession = createMiddleware<AppEnv>(async (c, next) => {
  const session = await clientSessionOf(c);
  if (session === null) return refuse(c, "session_required");

  const now = c.var.deps.now();
  if (now.getTime() - session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
    await touchSession(c.env.DB, session, now);
    const token = CLIENT.tokenOf(c);
    if (token !== null) setClientCookie(c, token);
  }
  c.set("clientSession", session);
  return next();
});

/** The signed-in client's session; requireClientSession has set it on every route that asks. */
export function clientOf(c: Context<AppEnv>): Session {
  const session = c.var.clientSession;
  if (session === undefined) throw new Error("client routes run after requireClientSession");
  return session;
}
