// Whose record a call is about, for the routes Growth may use while that person is still a lead
// (docs/decisions/0413-leads-for-growth.md): the client in the path, the chat's, the held booking's, or the one named in
// the query or the body.

import type { Context } from "hono";
import { routePath } from "hono/route";
import { heldBookingPerson } from "../domain/booking/held-bookings.ts";
import { isLead } from "../domain/clients/leads.ts";
import type { AppEnv } from "./context.ts";

/** The path's `:id`, read from the path itself, as a middleware over every route is given no parameters. */
function idIn(path: string, route: string): string | null {
  const at = route.split("/").indexOf(":id");
  return at === -1 ? null : (path.split("/")[at] ?? null);
}

/**
 * The client a booking names, where its route reads them: a GET's query, any other's body, whatever its query says. Null
 * where it names none, which the route then refuses.
 */
async function clientNamed(c: Context<AppEnv>): Promise<string | null> {
  if (c.req.method === "GET") return c.req.query("client") ?? null;
  // Read from a copy, so the key its write is kept under (./idempotency.ts), and the route, read the body as it was sent.
  const body: unknown = await c.req.raw
    .clone()
    .json()
    .catch(() => null);
  const client = typeof body === "object" && body !== null && "client" in body ? body.client : null;
  return typeof client === "string" ? client : null;
}

async function personAsked(c: Context<AppEnv>): Promise<string | null> {
  const route = routePath(c, -1);
  const id = idIn(c.req.path, route);
  if (id === null) return clientNamed(c);
  if (route.startsWith("/api/holds/")) return heldBookingPerson(c.env.DB, id);
  if (!route.startsWith("/api/conversations/")) return id;
  return c.env.DB.prepare("SELECT person_id FROM conversations WHERE id = ?1").bind(id).first<string>("person_id");
}

/** Whether the call is about someone still a lead. */
export async function asksOfALead(c: Context<AppEnv>): Promise<boolean> {
  const person = await personAsked(c);
  return person !== null && (await isLead(c.env.DB, person));
}
